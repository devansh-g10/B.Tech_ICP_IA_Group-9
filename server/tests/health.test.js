import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'

const config = { TRUST_PROXY_HOPS: 0, CLIENT_ORIGIN: 'http://localhost:5173' }

describe('blueprint API', () => {
  it('serves health without a database configured', async () => {
    const response = await request(createApp(config)).get('/api/v1/health').expect(200)
    expect(response.body).toEqual({ success: true, data: { database: 'disabled' } })
  })

  it('reports a configured but disconnected database', async () => {
    const app = createApp({ ...config, MONGODB_URI: 'mongodb://127.0.0.1:27017/arena_test' })
    const response = await request(app).get('/api/v1/health').expect(503)
    expect(response.body.error.code).toBe('DATABASE_UNAVAILABLE')
  })

  it('returns a consistent error for unknown routes', async () => {
    const response = await request(createApp(config)).get('/missing').expect(404)
    expect(response.body.error.code).toBe('NOT_FOUND')
  })
})
