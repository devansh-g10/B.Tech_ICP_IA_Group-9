import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

export function useLiveStage(pitchId, audience) {
  const connection = useRef(null)
  const [stage, setStage] = useState(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const [stream, setStream] = useState(null)
  const [reaction, setReaction] = useState(null)

  useEffect(() => {
    const socketUrl = import.meta.env.VITE_SOCKET_URL
      || (typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')
        ? 'https://b-tech-icp-ia-group-9.onrender.com'
        : undefined)
    const socket = io(socketUrl, {
      path: '/api/v1/live/socket.io', auth: { audience }, withCredentials: true, autoConnect: false,
    })
    connection.current = socket
    socket.on('connect', () => {
      socket.timeout(10000).emit('stage:join', { pitchId }, (failure, reply) => {
        if (failure || !reply?.success) {
          setError(reply?.error?.message ?? 'The live stage did not respond. Refresh to retry.')
          return
        }
        setStage(reply.data)
        setConnected(true)
        setError('')
        setStream(null)
      })
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('connect_error', (failure) => setError(failure.message))
    socket.on('stage:state', (next) => {
      setStage((current) => ({ ...current, ...next }))
      setStream(null)
    })
    socket.on('transcript:delta', ({ id, speaker, delta }) =>
      setStream((current) => ({ id, speaker, text: (current?.id === id ? current.text : '') + delta })))
    socket.on('audience:count', (audienceCount) => setStage((current) => current ? { ...current, audienceCount } : current))
    socket.on('audience:reaction', ({ emoji }) => setReaction({ emoji, id: crypto.randomUUID() }))
    socket.on('host:usage', (usage) => setStage((current) => current ? { ...current, usage } : current))
    socket.on('founder:feedback', (feedback) => setStage((current) => current ? { ...current, feedback } : current))
    socket.on('poll:results', (poll) => setStage((current) => current ? {
      ...current, polls: current.polls.map((item) => item.id === poll.id ? poll : item),
    } : current))
    socket.connect()
    return () => {
      socket.removeAllListeners()
      socket.disconnect()
      connection.current = null
    }
  }, [pitchId, audience])

  async function send(name, data = {}) {
    if (!connection.current?.connected || !connected) throw new Error('Reconnect to the stage before sending an action.')
    let response
    try {
      response = await connection.current.timeout(150000).emitWithAck(name, data)
    } catch {
      throw new Error('No server acknowledgement. Check the stage before trying again.')
    }
    if (!response?.success) throw new Error(response?.error?.message || 'The stage action failed.')
    if (name === 'audience:vote') {
      setStage((current) => ({ ...current, myVotes: { ...current.myVotes, [response.data.id]: response.data.myVote } }))
    }
    return response.data
  }

  return { stage, connected, error, stream, reaction, send }
}

