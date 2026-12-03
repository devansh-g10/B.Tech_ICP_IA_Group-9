import { useEffect, useState } from 'react'
import axios from 'axios'
import { DeckProfile } from './pages/DeckProfile.jsx'

export function App() {
  const [status, setStatus] = useState('Checking the API…')

  useEffect(() => {
    const controller = new AbortController()
    axios.get('/api/v1/health', { signal: controller.signal, timeout: 5000 })
      .then(({ data }) => {
        setStatus(data.data.database === 'connected' ? 'API and MongoDB are ready.' : 'API is ready. MongoDB is disabled.')
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setStatus(error.response?.status === 503 ? 'API is online. MongoDB is unavailable.' : 'API is unavailable.')
      })
    return () => controller.abort()
  }, [])

  return (
    <main className="mx-auto max-w-xl px-6 py-20">
      <h1 className="text-4xl font-semibold">Shark Tank Arena</h1>
      <DeckProfile />
      <p className="mt-4 text-amber-200" role="status">{status}</p>
    </main>
  )
}
