import { Server } from 'socket.io'
import cookieParser from 'cookie-parser'
import { setTimeout as wait } from 'node:timers/promises'
import { Event, Pitch } from '../models/index.js'
import { accountCookie, audienceCookie } from '../middlewares/auth.js'
import { findSessionUser, verifyAccountToken, verifyAudienceToken } from '../services/auth.js'
import { hashVoter, pauseStage } from '../services/stage.js'
import { ApiError } from '../utils/http.js'

const publicRoom = (id) => 'stage:' + id
const scopedRoom = (id, role) => publicRoom(id) + ':' + role

const supported = [
  'founder:pitch', 'founder:answer', 'founder:offer-response', 'audience:react', 'audience:vote',
  'host:start', 'host:pause', 'host:resume', 'host:skip-shark', 'host:finish-qna', 'host:timer',
  'host:phase', 'host:launch-poll', 'host:close-poll', 'host:moderate',
]
const publicError = (error) => error instanceof ApiError
  ? { code: error.code, message: error.message } : { code: 'STAGE_FAILED', message: 'The stage could not process that request.' }

async function identityFor(socket, env) {
  const cookies = socket.request.cookies ?? {}
  if (socket.handshake.auth.audience === true) {
    const claims = verifyAudienceToken(cookies[audienceCookie], env.JWT_SECRET)
    if (claims && await Event.exists({ _id: claims.eventId, status: 'live' })) {
      return { id: claims.sub, role: 'audience', eventId: claims.eventId }
    }
  } else {
    const user = await findSessionUser(verifyAccountToken(cookies[accountCookie], env.JWT_SECRET))
    if (user && ['founder', 'host'].includes(user.role)) return { id: user.id, role: user.role }
  }
  throw new ApiError(401, 'STAGE_AUTH_REQUIRED', 'Sign in or join a live event to connect.')
}

export function attachLive(server, { env, stage, selectEngine }) {
  const io = new Server(server, {
    path: '/api/v1/live/socket.io', maxHttpBufferSize: 32 * 1024,
    cors: { origin: env.CLIENT_ORIGIN, credentials: true },
    allowRequest: (req, done) => done(null, !req.headers.origin || req.headers.origin === env.CLIENT_ORIGIN),
  })
  io.engine.use(cookieParser())
  const snapshots = new Map()
  const queues = new Map()
  const throttle = new Map()
  const disconnectTimers = new Map()
  const pollTimers = new Map()

  function audienceCount(pitchId) {
    const members = io.sockets.adapter.rooms.get(scopedRoom(pitchId, 'audience')) ?? []
    return new Set([...members].map((id) => io.sockets.sockets.get(id)?.data.identity.id).filter(Boolean)).size
  }

  function emitCount(pitchId) {
    io.to(publicRoom(pitchId)).emit('audience:count', audienceCount(pitchId))
  }

  function authorizedRate(identity, event, delay) {
    const key = [identity.role, identity.id, event].join(':')
    const current = Date.now()
    if ((throttle.get(key) ?? 0) > current) throw new ApiError(429, 'STAGE_RATE_LIMIT', 'Please wait before trying again.')
    throttle.set(key, current + delay)
  }

  function publish(pitchId) {
    const pending = queues.get(pitchId) ?? Promise.resolve()
    const next = pending.catch(() => {}).then(async () => {
      const members = io.sockets.adapter.rooms.get(publicRoom(pitchId))
      if (!members?.size) return
      const pitch = await Pitch.findById(pitchId)
      if (!pitch) return
      const old = snapshots.get(pitchId)
      const data = await stage.snapshot(pitch)
      const room = io.to(publicRoom(pitchId))
      if (old?.phase !== data.phase) room.emit('stage:phase', data.phase)
      if (old?.speaking !== data.speaking) room.emit('shark:speaking', data.speaking)
      if (String(old?.deadlineAt) !== String(data.deadlineAt)) room.emit('stage:timer', { deadlineAt: data.deadlineAt, serverTime: data.serverTime })
      if (Boolean(old?.pausedAt) !== Boolean(data.pausedAt)) room.emit(data.pausedAt ? 'stage:paused' : 'stage:resumed', { pausedAt: data.pausedAt })
      if (old?.outcome?.type !== data.outcome?.type && data.outcome) room.emit('stage:outcome', data.outcome)
      for (const offer of data.offers) {
        const previous = old?.offers.find((item) => String(item._id) === String(offer._id))
        if (!previous) room.emit('offer:new', offer)
        else if (previous.version !== offer.version || previous.status !== offer.status) room.emit('offer:updated', offer)
      }
      for (const message of data.transcript) {
        if (old?.transcript.some((entry) => entry._id === message._id)) continue
        if (data.question && message.sequence === Number(data.question.id) * 2) {
          const parts = message.text.match(/\S+\s*/g) ?? []
          for (let index = 0; index < parts.length; index += 3) {
            room.emit('transcript:delta', { id: message._id, speaker: message.speaker, delta: parts.slice(index, index + 3).join('') })
            await wait(25)
          }
        }
        room.emit('transcript:message', message)
      }
      snapshots.set(pitchId, data)
      room.emit('stage:state', data)
      if (io.sockets.adapter.rooms.get(scopedRoom(pitchId, 'host'))?.size && data.eventId) {
        io.to(scopedRoom(pitchId, 'host')).emit('host:usage', await stage.eventUsage(data.eventId))
      }
      if (io.sockets.adapter.rooms.get(scopedRoom(pitchId, 'founder'))?.size && pitch.aiFeedback) {
        io.to(scopedRoom(pitchId, 'founder')).emit('founder:feedback', pitch.aiFeedback)
      }
    })
    queues.set(pitchId, next)
    void next.catch((error) => console.warn('Live stage publish failed:', error.code ?? error.name))
      .finally(() => {
        if (queues.get(pitchId) === next) queues.delete(pitchId)
        if (!io.sockets.adapter.rooms.get(publicRoom(pitchId))?.size) snapshots.delete(pitchId)
      })
    return next
  }

  function publishPoll(pitchId, poll) {
    const key = pitchId + ':' + poll.id
    const previous = pollTimers.get(key)
    if (previous) {
      previous.poll = poll
      return
    }
    const state = { poll }
    state.timer = setTimeout(() => {
      pollTimers.delete(key)
      const { myVote: privateVote, ...publicPoll } = state.poll
      io.to(publicRoom(pitchId)).emit('poll:results', publicPoll)
    }, 200)
    pollTimers.set(key, state)
  }

  function founderDeparted(pitchId) {
    if (io.sockets.adapter.rooms.get(scopedRoom(pitchId, 'founder'))?.size || disconnectTimers.has(pitchId)) return
    const timer = setTimeout(async () => {
      disconnectTimers.delete(pitchId)
      if (io.sockets.adapter.rooms.get(scopedRoom(pitchId, 'founder'))?.size) return
      try {
        const pitch = await Pitch.findOne({ _id: pitchId, mode: 'live', phase: { $in: ['PITCH', 'QNA', 'OFFERS', 'NEGOTIATION'] } })
        if (pitch && !pitch.pausedAt) {
          await pauseStage(pitch, true, 'disconnect')
          if (io.sockets.adapter.rooms.get(scopedRoom(pitchId, 'founder'))?.size) {
            await pauseStage(await Pitch.findById(pitchId), false, 'disconnect')
          }
          await publish(pitchId)
        }
      } catch (error) {
        if (!(error instanceof ApiError)) console.warn('Founder pause failed:', error.code ?? error.name)
      }
    }, env.FOUNDER_RECONNECT_GRACE_MS ?? 15000)
    disconnectTimers.set(pitchId, timer)
  }

  io.use((socket, next) => {
    identityFor(socket, env).then((identity) => { socket.data.identity = identity; next() }, (error) => {
      next(new Error(publicError(error).message))
    })
  })

  io.on('connection', (socket) => {
    const handle = (name, action) => socket.on(name, async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {}
      try {
        const identity = await identityFor(socket, env)
        reply({ success: true, data: await action(identity, payload) })
      } catch (error) {
        if (!(error instanceof ApiError)) console.warn('Stage action failed:', error.code ?? error.name)
        reply({ success: false, error: publicError(error) })
      }
    })

    handle('stage:join', async (identity, payload) => {
      authorizedRate(identity, 'join', 100)
      const pitch = await stage.access(payload?.pitchId, identity)
      if (!socket.connected) return null
      if (socket.data.pitchId && socket.data.pitchId !== pitch.id) throw new ApiError(409, 'STAGE_ALREADY_JOINED', 'Reconnect before changing stages.')
      socket.data.pitchId = pitch.id
      let current = pitch
      await socket.join([publicRoom(pitch.id), scopedRoom(pitch.id, identity.role)])
      if (identity.role === 'founder') {
        clearTimeout(disconnectTimers.get(pitch.id))
        disconnectTimers.delete(pitch.id)
        if (pitch.pauseReason === 'disconnect') current = await pauseStage(pitch, false, 'disconnect')
      }
      const data = await stage.snapshot(current)
      if (!snapshots.has(pitch.id)) snapshots.set(pitch.id, data)
      if (current !== pitch) void publish(pitch.id)
      emitCount(pitch.id)
      const privateData = {}
      if (identity.role === 'host' && data.eventId) privateData.usage = await stage.eventUsage(data.eventId)
      if (identity.role === 'founder') {
        const session = await selectEngine(current).session(current)
        privateData.feedback = session.feedback
      }
      if (identity.role === 'audience') {
        const polls = await stage.votesFor(pitch.id, hashVoter(identity.id))
        privateData.myVotes = Object.fromEntries(polls.map((poll) => [poll.id, poll.myVote]))
      }
      return { ...data, ...privateData, audienceCount: audienceCount(pitch.id) }
    })

    for (const name of supported) handle(name, async (identity, payload) => {
      const pitchId = socket.data.pitchId
      if (!pitchId) throw new ApiError(403, 'STAGE_JOIN_REQUIRED', 'Join the stage before sending actions.')
      if (identity.role !== 'audience') authorizedRate(identity, name, 150)
      const result = await stage.act(pitchId, identity, name, payload)
      if (name === 'audience:react') io.to(publicRoom(pitchId)).emit('audience:reaction', result)
      else if (name === 'audience:vote') publishPoll(pitchId, result)
      else void publish(pitchId)
      if (name === 'audience:vote') return { id: result.id, myVote: result.myVote }
      if (name === 'founder:offer-response') return result
      return null
    })

    socket.on('disconnect', () => {
      const pitchId = socket.data.pitchId
      if (!pitchId) return
      emitCount(pitchId)
      if (socket.data.identity.role === 'founder') founderDeparted(pitchId)
      if (!io.sockets.adapter.rooms.get(publicRoom(pitchId))?.size) snapshots.delete(pitchId)
    })
  })

  let ticking = false
  let ticks = 0
  const ticker = setInterval(async () => {
    if (ticking) return
    ticking = true
    try {
      const due = await Pitch.find({
        phase: { $in: ['OFFERS', 'NEGOTIATION'] }, pausedAt: null, deadlineAt: { $ne: null, $lte: new Date() },
      }).limit(50)
      for (const pitch of due) if (await stage.expire(pitch)) void publish(pitch.id)
      for (const [key, time] of throttle) if (time <= Date.now()) throttle.delete(key)
      ticks += 1
      if (ticks % 10 === 0) {
        for (const socket of io.sockets.sockets.values()) {
          try {
            const identity = await identityFor(socket, env)
            if (socket.data.pitchId) await stage.access(socket.data.pitchId, identity)
          } catch {
            socket.disconnect(true)
          }
        }
      }
    } catch (error) {
      console.warn('Stage timer failed:', error.code ?? error.name)
    } finally {
      ticking = false
    }
  }, 1000)
  ticker.unref()

  function close(callback) {
    clearInterval(ticker)
    for (const timer of disconnectTimers.values()) clearTimeout(timer)
    for (const { timer } of pollTimers.values()) clearTimeout(timer)
    io.close(callback)
    for (const timer of disconnectTimers.values()) clearTimeout(timer)
  }

  return { io, publish, close, broadcastReaction: (pitchId, result) => io.to(publicRoom(pitchId)).emit('audience:reaction', result), publishPoll }
}
