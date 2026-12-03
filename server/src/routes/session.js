import { Router, json } from 'express'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { User, Session } from '../models/index.js'
import { findSessionUser, verifyAccountToken } from '../services/auth.js'
import { ApiError, send } from '../utils/http.js'

const login = z.strictObject({ email: z.email().max(254).transform(s => s.toLowerCase()),
  password: z.string().min(8).refine(s => Buffer.byteLength(s) <= 72) })
const register = login.extend({ name: z.string().trim().min(1).max(80).optional(),
  role: z.enum(['founder', 'host']).default('founder') })
const view = user => ({ id: user.id, name: user.name, email: user.email, role: user.role.toLowerCase() })

export function createAuthenticated(env = {}) {
  return async function authenticated(req, res, next) {
    if (mongoose.isObjectIdOrHexString(req.sessionId)) {
      const session = await Session.findOne({ _id: req.sessionId, expiresAt: { $gt: new Date() } }).populate('user')
      if (session?.user) {
        req.user = view(session.user)
        return next()
      }
    }
    const rawCookie = req.cookies?.arena_session
    if (rawCookie && env.JWT_SECRET) {
      const claims = verifyAccountToken(rawCookie, env.JWT_SECRET)
      const user = await findSessionUser(claims)
      if (user) {
        req.user = view(user)
        return next()
      }
    }
    throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in.')
  }
}

export const authenticated = createAuthenticated()

export function sessionRouter(env) {
  const router = Router()
  const authGuard = createAuthenticated(env)
  const prod = env.NODE_ENV === 'production'
  const cookie = { httpOnly: true, secure: prod, sameSite: prod ? 'none' : 'lax', path: '/api/v1' }
  router.post(['/register', '/login'], rateLimit({ limit: 15, windowMs: 600000 }), json({ limit: '4kb' }), async (req, res) => {
    if (!env.JWT_SECRET || mongoose.connection.readyState !== 1) throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Sign-in unavailable.')
    const creating = req.path === '/register'
    const result = (creating ? register : login).safeParse(req.body)
    if (!result.success) throw new ApiError(400, 'INVALID_INPUT', 'Check your account details.')
    const { email, password, name, role } = result.data
    let user
    if (creating) {
      try {
        await User.init()
        user = await User.create({ email, name: name || email.split('@')[0].slice(0, 80), role, passwordHash: await bcrypt.hash(password, 12) })
      } catch (error) {
        if (error.code === 11000) throw new ApiError(409, 'EMAIL_IN_USE', 'Email already registered.')
        throw error
      }
    } else {
      user = await User.findOne({ email }).select('+passwordHash')
      if (!user || !await bcrypt.compare(password, user.passwordHash)) throw new ApiError(401, 'INVALID_LOGIN', 'Email or password is incorrect.')
    }
    const session = await Session.create({ user: user.id, expiresAt: new Date(Date.now() + 3600000) })
    const token = jwt.sign({ role: user.role.toUpperCase() }, env.JWT_SECRET, { subject: user.id, expiresIn: '1h' })
    res.cookie('arena_session', session.id, { ...cookie, signed: true, maxAge: 3600000 }).set('Cache-Control', 'no-store')
    return send(res, { user: view(user), accessToken: token }, creating ? 201 : 200)
  })
  router.get('/me', authGuard, (req, res) => send(res.set('Cache-Control', 'no-store'), { user: req.user }))
  router.post('/logout', async (req, res) => {
    if (mongoose.isObjectIdOrHexString(req.sessionId)) await Session.deleteOne({ _id: req.sessionId })
    res.clearCookie('arena_session', cookie)
    res.clearCookie('arena_audience', cookie)
    return send(res, { signedOut: true })
  })
  return router
}
