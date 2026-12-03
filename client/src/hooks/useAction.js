import { useState } from 'react'
import { errorMessage } from '../services/api.js'

export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(task) {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  return { busy, error, run }
}

