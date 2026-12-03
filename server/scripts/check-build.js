import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createApp } from '../src/app.js'

for (const file of readdirSync('src', { recursive: true }).filter((name) => name.endsWith('.js'))) {
  const result = spawnSync(process.execPath, ['--check', 'src/' + file], { stdio: 'inherit' })
  if (result.status !== 0) process.exit(1)
}

createApp({ TRUST_PROXY_HOPS: 0, CLIENT_ORIGIN: 'http://localhost:5173' })
console.log('Server syntax and application assembly verified.')
