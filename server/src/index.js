import mongoose from 'mongoose'
import { readEnv } from './config/env.js'
import { connectDatabase } from './config/database.js'
import { createApp } from './app.js'
import { Event, Pitch, Session, Startup, User } from './models/index.js'

async function start() {
  const env = readEnv()
  await connectDatabase(env.MONGODB_URI)
  await Promise.all([User.init(), Session.init(), Startup.init(), Event.init(), Pitch.init()])
  const server = createApp(env).listen(env.PORT, () => console.log('Arena API listening on port ' + env.PORT))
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
