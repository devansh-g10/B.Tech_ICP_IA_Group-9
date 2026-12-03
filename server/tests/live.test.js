import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import mongoose from 'mongoose'
import request from 'supertest'
import { io } from 'socket.io-client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/config/database.js'
import { Event, Pitch, Startup, User } from '../src/models/index.js'
import { attachLive } from '../src/realtime/live.js'
import { createSession, joinEvent } from '../src/services/auth.js'
import { calculateTerms, planInvestment } from '../src/services/finance.js'
import { respondToOffer } from '../src/services/negotiation.js'

const objectId = () => new mongoose.Types.ObjectId()
const base = { instrument: 'EQUITY', amount: 5000000, equity: 5,
  annualInterest: 0, termMonths: 0, royaltyRate: 0, royaltyCap: 0, partners: [] }

it('calculates ChaiCart valuation, dilution, and revenue multiple in minor units', () => {
  expect(calculateTerms(base, 420000, 90)).toMatchObject({
    postMoney: 100000000, preMoney: 95000000, annualRevenue: 5040000, revenueMultiple: 19.84, founderOwnership: 85.5,
  })
  expect(calculateTerms(base, 0).revenueMultiple).toBeNull()
  expect(calculateTerms({ ...base, instrument: 'DEBT', equity: 0, termMonths: 24, annualInterest: 8 }, 0))
    .toMatchObject({ postMoney: null, preMoney: null, founderOwnership: 100, debtRepayment: 5800000 })
  expect(calculateTerms({ ...base, instrument: 'ROYALTY', equity: 0, royaltyRate: 5, royaltyCap: 6500000 }, 420000))
    .toMatchObject({ postMoney: null, monthlyRoyalty: 21000, royaltyCap: 6500000 })
})

it('validates exact joint contributions, ownership and insufficient budgets', () => {
  const one = String(objectId())
  const two = String(objectId())
  const terms = { ...base, amount: 0.3, partners: [{ sharkId: one, contribution: 0.1 }, { sharkId: two, contribution: 0.2 }] }
  const panel = [{ shark: one, remainingBudget: 0.5 }, { shark: two, remainingBudget: 0.3 }]
  expect([...planInvestment({ terms, sharkId: one, panel }).remaining]).toEqual([[one, 0.4], [two, 0.1]])
  expect(() => planInvestment({ terms: { ...terms, equity: 50 }, sharkId: one, panel })).toThrow('minimum ownership')
  expect(() => planInvestment({ terms, sharkId: one, panel: [panel[0]] })).toThrow('enough budget')
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('live stage with MongoDB', () => {
  const database = 'arena_live_test_' + randomUUID().replaceAll('-', '')
  const secret = randomBytes(32).toString('hex')
  const env = { JWT_SECRET: secret, CLIENT_ORIGIN: 'http://localhost:5173', TRUST_PROXY_HOPS: 0,
    FOUNDER_RECONNECT_GRACE_MS: 40 }
  let founder, host, startup, event, pitch, server, live, origin
  const sockets = new Set()
  const shark = objectId()
  const otherShark = objectId()
  const panel = [
    { shark, name: 'Vikram', initialBudget: 8000000, remainingBudget: 8000000 },
    { shark: otherShark, name: 'Meher', initialBudget: 6000000, remainingBudget: 6000000 },
  ]

  beforeAll(async () => {
    await connectDatabase(process.env.TEST_MONGODB_URI, { dbName: database })
    founder = await User.create({ name: 'Founder', email: 'founder@example.test', passwordHash: 'placeholder', role: 'founder' })
    host = await User.create({ name: 'Host', email: 'host@example.test', passwordHash: 'placeholder', role: 'host' })
    startup = await Startup.create({ founder: founder.id, name: 'Test ChaiCart', monthlyRevenue: 420000,
      confirmationStatus: 'confirmed', currency: 'INR' })
    event = await Event.create({ host: host.id, title: 'Arena', code: 'LIVE4', status: 'live', panel })
    pitch = await Pitch.create({ founder: founder.id, startup: startup.id, event: event.id, panel,
      phase: 'PITCH', mode: 'live', deadlineAt: new Date(Date.now() + 600000) })
    const app = createApp(env)
    server = createServer(app)
    live = attachLive(server, { env, stage: app.locals.stage, selectEngine: app.locals.selectEngine })
    app.locals.live = live
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    origin = 'http://127.0.0.1:' + server.address().port
  }, 15000)

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect())
    if (live) await new Promise((resolve) => live.close(resolve))
    if (mongoose.connection.name === database) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  }, 10000)

  async function connect(cookie, audience = false) {
    const socket = io(origin, { path: '/api/v1/live/socket.io', auth: { audience },
      extraHeaders: { Cookie: cookie, Origin: env.CLIENT_ORIGIN }, reconnection: false, forceNew: true })
    sockets.add(socket)
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve)
      socket.once('connect_error', reject)
    })
    return socket
  }
  const emit = (socket, name, data) => socket.timeout(6000).emitWithAck(name, data)
  async function until(predicate) {
    for (let attempt = 0; attempt < 35; attempt += 1) {
      if (await predicate()) return
      await wait(35)
    }
    throw new Error('Expected stage state was not reached.')
  }

  it('secures room access, deduplicates votes, and pauses and resumes after founder reconnection', async () => {
    const founderCookie = 'arena_session=' + await createSession(founder, secret)
    const hostCookie = 'arena_session=' + await createSession(host, secret)
    const audienceCookie = 'arena_audience=' + (await joinEvent(event.code, secret)).token
    await expect(connect('', true)).rejects.toThrow('Sign in or join')
    const founderSocket = await connect(founderCookie)
    const hostSocket = await connect(hostCookie)
    const audienceSocket = await connect(audienceCookie, true)
    expect((await emit(audienceSocket, 'stage:join', { pitchId: String(objectId()) })).success).toBe(false)
    await wait(120)
    for (const socket of [founderSocket, hostSocket, audienceSocket]) {
      const joined = await emit(socket, 'stage:join', { pitchId: pitch.id })
      expect(joined.success).toBe(true)
      expect(joined.data).not.toHaveProperty('evaluations')
    }
    expect((await emit(audienceSocket, 'host:pause', {})).error.code).toBe('STAGE_FORBIDDEN')
    const poll = await request(origin).post('/api/v1/pitches/' + pitch.id + '/stage/actions/host:launch-poll')
      .set('Cookie', hostCookie).send({ question: 'Deal or No Deal?', options: ['Deal', 'No Deal'] }).expect(200)
    const vote = { pollId: poll.body.data.id, choice: 0 }
    expect((await emit(audienceSocket, 'audience:vote', vote)).success).toBe(true)
    await wait(450)
    expect((await emit(audienceSocket, 'audience:vote', vote)).success).toBe(false)
    founderSocket.disconnect()
    await until(async () => (await Pitch.findById(pitch.id)).pauseReason === 'disconnect')
    const back = await connect(founderCookie)
    expect((await emit(back, 'stage:join', { pitchId: pitch.id })).data.pausedAt).toBeNull()
    expect((await Pitch.findById(pitch.id)).pausedAt).toBeNull()
    back.disconnect()
  }, 15000)

  it('settles a joint deal once under concurrent duplicate accepts and rejects expired offers', async () => {
    const terms = { ...base, partners: [
      { sharkId: String(shark), contribution: 3000000 },
      { sharkId: String(otherShark), contribution: 2000000 },
    ] }
    const deal = await Pitch.create({ founder: founder.id, startup: startup.id, event: event.id, panel,
      phase: 'OFFERS', mode: 'live', deadlineAt: new Date(Date.now() + 60000),
      offers: [
        { shark, amount: base.amount, equity: base.equity, terms, expiresAt: new Date(Date.now() + 60000) },
        { shark, amount: base.amount, equity: base.equity, terms, expiresAt: new Date(Date.now() - 1) },
      ],
    })
    const actor = { ...founder.toObject(), id: founder.id }
    const input = { action: 'accept', offerId: deal.offers[0].id, version: 0, requestId: randomUUID() }
    await expect(respondToOffer(deal.id, actor, { ...input, offerId: deal.offers[1].id }, { env }))
      .rejects.toMatchObject({ code: 'OFFER_EXPIRED' })
    const [a, b] = await Promise.all([
      respondToOffer(deal.id, actor, input, { env }), respondToOffer(deal.id, actor, input, { env }),
    ])
    expect(a).toEqual(b)
    expect(a.status).toBe('accepted')
    const stored = await Pitch.findById(deal.id)
    expect(stored.phase).toBe('DEAL')
    expect(stored.offers[0].status).toBe('accepted')
    expect((await Event.findById(event.id)).panel.map((entry) => entry.remainingBudget)).toEqual([5000000, 4000000])
    await expect(respondToOffer(deal.id, actor, { ...input, requestId: randomUUID() }, { env }))
      .rejects.toMatchObject({ code: 'OFFER_INACTIVE' })
  }, 20000)

  it('does not overspend an event budget across two different pitches', async () => {
    const shared = await Event.create({ host: host.id, title: 'Concurrent pitches', code: 'RACE4', status: 'live', panel })
    const payload = {
      founder: founder.id, startup: startup.id, event: shared.id, panel, mode: 'live', phase: 'OFFERS',
      deadlineAt: new Date(Date.now() + 60000), offers: [{ shark, amount: base.amount, equity: base.equity, terms: base }],
    }
    const pitches = await Pitch.create([payload, payload])
    const actor = { id: founder.id, role: 'founder' }
    const results = await Promise.allSettled(pitches.map((item) =>
      respondToOffer(item.id, actor, { action: 'accept', offerId: item.offers[0].id, version: 0, requestId: randomUUID() }, { env })))
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1)
    expect(results.find((item) => item.status === 'rejected').reason).toMatchObject({ code: 'INSUFFICIENT_BUDGET' })
    expect((await Event.findById(shared.id)).panel[0].remainingBudget).toBe(3000000)
    expect(await Pitch.countDocuments({ event: shared.id, phase: 'DEAL' })).toBe(1)
  }, 20000)
})
