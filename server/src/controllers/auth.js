import * as auth from '../services/auth.js'
import { accountCookie, audienceCookie } from '../middlewares/auth.js'
import { send } from '../utils/http.js'

export function authControllers(env) {
  const prod = env.NODE_ENV === 'production'
  const cookie = { httpOnly: true, secure: prod, sameSite: prod ? 'none' : 'strict', path: '/api/v1' }

  async function respondWithSession(req, res, user, status) {
    const token = await auth.createSession(user, env.JWT_SECRET)
    await auth.revokeSession(auth.verifyAccountToken(req.cookies[accountCookie], env.JWT_SECRET))
    res.cookie(accountCookie, token, { ...cookie, maxAge: auth.sessionSeconds * 1000 })
    return send(res, { user: auth.publicUser(user) }, status)
  }

  return {
    register: async (req, res) => respondWithSession(req, res, await auth.register(req.validated), 201),
    login: async (req, res) => respondWithSession(req, res, await auth.login(req.validated), 200),
    me: (req, res) => send(res, { user: auth.publicUser(req.user) }),
    logout: async (req, res) => {
      await auth.revokeSession(auth.verifyAccountToken(req.cookies[accountCookie], env.JWT_SECRET))
      res.clearCookie(accountCookie, cookie)
      res.clearCookie(audienceCookie, cookie)
      return send(res, null)
    },
    join: async (req, res) => {
      const { token, event } = await auth.joinEvent(req.validated.code, env.JWT_SECRET)
      res.cookie(audienceCookie, token, { ...cookie, maxAge: auth.audienceSeconds * 1000 })
      return send(res, { event }, 201)
    },
  }
}
