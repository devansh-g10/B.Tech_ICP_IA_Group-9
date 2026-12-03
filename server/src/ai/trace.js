export function createTrace(env = {}) {
  const verbose = env.NODE_ENV === 'development' && Boolean(env.AI_TRACE_LOG)
  return async (name, meta = {}, operation) => {
    const started = Date.now()
    try {
      return await operation()
    } finally {
      if (verbose) {
        console.debug('[ai-trace]', name, { ...meta, durationMs: Date.now() - started })
      }
    }
  }
}
