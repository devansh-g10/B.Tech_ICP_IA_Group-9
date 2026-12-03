import mongoose from 'mongoose'
import { createApp } from './app.js'
import { connectDatabase } from './config/database.js'
import { readEnv } from './config/env.js'

async function start() {
  const env = readEnv()
  if (env.MONGODB_URI) {
    try {
      await connectDatabase(env.MONGODB_URI)
    } catch {
      throw new Error('MongoDB connection failed. Check the server configuration.')
    }
  }

  const server = createApp(env).listen(env.PORT, () => {
    console.log('Arena API listening on port ' + env.PORT)
  })
  server.on('error', async (error) => {
    console.error('API listener failed:', error.code)
    await mongoose.disconnect()
    process.exitCode = 1
  })
  function shutdown() {
    server.close(async () => mongoose.disconnect())
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

start().catch(async (error) => {
  console.error('API startup failed:', error.message)
  await mongoose.disconnect()
  process.exitCode = 1
})
