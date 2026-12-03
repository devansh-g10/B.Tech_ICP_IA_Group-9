import { useEffect, useState } from 'react'
import { api } from '../services/api.js'

export function useResource(path) {
  const [request, setRequest] = useState(0)
  const [state, setState] = useState(null)
  const key = path + ':' + request

  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    api.get(path, { signal: controller.signal })
      .then(({ data }) => setState({ key, data: data.data }))
      .catch((error) => {
        if (!controller.signal.aborted) setState({ key, error })
      })
    return () => controller.abort()
  }, [path, key])

  const current = state?.key === key ? state : null
  return {
    ...current,
    loading: Boolean(path) && state?.key !== key,
    refresh: () => setRequest((version) => version + 1),
  }
}

