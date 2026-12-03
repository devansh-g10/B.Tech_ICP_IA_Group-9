import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import mongoose from 'mongoose'
import { readEnv } from './config/env.js'
import { connectDatabase } from './config/database.js'
import { createApp } from './app.js'
import { Event, Pitch, Poll, Scorecard, Session, Shark, StageMessage, Startup, User } from './models/index.js'
import { attachLive } from './realtime/live.js'

async function start() {
  const env = readEnv()
  if (env.MONGODB_URI) {
    await connectDatabase(env.MONGODB_URI)
    await Promise.all([
      User.init(), Session.init(), Shark.init(), Startup.init(),
      Event.init(), Pitch.init(), Poll.init(), Scorecard.init(), StageMessage.init(),
    ])
    if (await Shark.countDocuments() === 0) {
      const sharks = JSON.parse(await readFile(new URL('./ai/personas/sharks.json', import.meta.url), 'utf8'))
      for (const shark of sharks) {
        await Shark.updateOne({ slug: shark.slug }, { $set: shark }, { upsert: true, runValidators: true })
      }
      console.log('Seeded ' + sharks.length + ' fictional sharks.')
    }
  }
  const app = createApp(env)
  const server = createServer(app)
  const live = attachLive(server, { env, stage: app.locals.stage, selectEngine: app.locals.selectEngine })
  app.locals.live = live

  server.listen(env.PORT, () => console.log('Arena API listening on port ' + env.PORT))
  server.on('error', async (error) => {
    console.error('API listener failed:', error.code)
    await mongoose.disconnect()
    process.exitCode = 1
  })
  function shutdown() {
    live.close(() => server.close(async () => mongoose.disconnect()))
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

start().catch(async (error) => {
  console.error('API startup failed:', error.message)
  await mongoose.disconnect()
  process.exitCode = 1
})
