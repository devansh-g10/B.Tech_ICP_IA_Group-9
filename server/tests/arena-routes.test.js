import { afterEach, expect, it, vi } from 'vitest'
import mongoose from 'mongoose'
import { arenaRouter } from '../src/routes/arena.js'
import { Session, Startup } from '../src/models/index.js'

const sessionId = new mongoose.Types.ObjectId().toString()
const router = arenaRouter({})
function get(url, session) {
  return new Promise((resolve, reject) => {
    const req = { url, method: 'GET', sessionId: session, headers: {} }
    const res = { set: () => res, status: () => res, json: resolve }
    router.handle(req, res, err => reject(err || new Error('Unmatched route')))
  })
}
function signIn(role) {
  vi.spyOn(Session, 'findOne').mockReturnValue({ populate: async () => ({ user: { id: sessionId, role } }) })
}
afterEach(() => vi.restoreAllMocks())
it('requires login for the practice lobby', async () => {
  await expect(get('/pitches/' + sessionId)).rejects.toMatchObject({ status: 401 })
})
it('denies host access to founder startup management', async () => {
  signIn('host')
  await expect(get('/startups', sessionId)).rejects.toMatchObject({ status: 403 })
})
it('loads the signed-in founder’s startup list through the dashboard route', async () => {
  signIn('founder')
  const query = { select: () => query, sort: async () => [] }
  vi.spyOn(Startup, 'find').mockReturnValue(query)
  await expect(get('/startups', sessionId)).resolves.toMatchObject({ data: [] })
  expect(Startup.find).toHaveBeenCalledWith(expect.objectContaining({ founder: sessionId }))
})
