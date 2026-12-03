import { readFile } from 'node:fs/promises'
import bcrypt from 'bcrypt'
import mongoose from 'mongoose'
import { readEnv } from '../src/config/env.js'
import { connectDatabase } from '../src/config/database.js'
import { User, Shark } from '../src/models/index.js'
import { PASSWORD_ROUNDS } from '../src/services/auth.js'
import { emailAddress, newPassword } from '../src/validators/auth.js'

async function seed() {
  const env = readEnv()
  const adminOnly = process.argv[2] === '--admin'
  if (env.NODE_ENV === 'production' && !adminOnly) throw new Error('Production seeding requires --admin.')
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase()
  if (adminOnly && !emailAddress.safeParse(adminEmail).success) throw new Error('Set a valid SEED_ADMIN_EMAIL.')
  const parsed = newPassword.safeParse(process.env.SEED_PASSWORD)
  if (!parsed.success) throw new Error('Set SEED_PASSWORD to at least 12 characters and at most 72 UTF-8 bytes.')
  await connectDatabase(env.MONGODB_URI)
  await Promise.all([User.init(), Shark.init()])
  const passwordHash = await bcrypt.hash(parsed.data, PASSWORD_ROUNDS)
  for (const role of adminOnly ? ['admin'] : ['founder', 'host', 'admin']) {
    const email = adminOnly ? adminEmail : role + '@arena.example'
    const result = await User.updateOne(
      { email, role },
      { $setOnInsert: { email, role, name: 'Arena ' + role, passwordHash } },
      { upsert: true },
    )
    console.log(result.upsertedCount ? 'Created ' + email : 'Already exists: ' + email)
  }
  if (adminOnly) return
  const file = new URL('../src/ai/personas/sharks.json', import.meta.url)
  const sharks = JSON.parse(await readFile(file, 'utf8'))
  for (const shark of sharks) {
    await Shark.updateOne({ slug: shark.slug }, { $set: shark }, { upsert: true, runValidators: true })
  }
  console.log('Seeded ' + sharks.length + ' fictional sharks.')
}

try {
  await seed()
} catch (error) {
  console.error('Seed failed:', error.code === 11000 ? 'A seed email belongs to an account with a different role.' : error.message)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
