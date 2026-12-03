import { useState } from 'react'
import { errorMessage } from '../services/api.js'

export function useAction(formatError = errorMessage) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(task) {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (failure) {
      setError(formatError(failure))
    } finally {
      setBusy(false)
    }
  }

  return { busy, error, run }
}

