import { createContext, useCallback, useEffect, useState } from 'react'
import { api } from '../services/api.js'

export const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')

  const restore = useCallback(async (signal) => {
    setStatus('loading')
    try {
      const response = await api.get('/auth/me', { signal })
      if (signal?.aborted) return
      setUser(response.data.data.user)
      setStatus('ready')
    } catch (error) {
      if (signal?.aborted) return
      setUser(null)
      setStatus(error.response?.status === 401 ? 'ready' : 'unavailable')
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    restore(controller.signal)
    return () => controller.abort()
  }, [restore])

  async function signIn(action, fields) {
    const response = await api.post('/auth/' + action, fields)
    const nextUser = response.data.data.user
    setUser(nextUser)
    setStatus('ready')
    return nextUser
  }

  async function signOut() {
    await api.post('/auth/logout')
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, status, restore, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}
