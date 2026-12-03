import { Router, json } from 'express'
import { rateLimit } from 'express-rate-limit'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { z } from 'zod'
import { ApiError, send } from '../utils/http.js'

const credentials = z.strictObject({ email: z.email().max(254).transform(s => s.toLowerCase()),
  password: z.string().min(8).refine(s => Buffer.byteLength(s) <= 72) })

export function founderSessionRouter(env) {
  const router = Router()
  router.post(['/register', '/login'], rateLimit({ limit: 15, windowMs: 600000,
    message: { error: { message: 'Too many attempts. Try again later.' } } }), json({ limit: '2kb' }), async (req, res) => {
    if (!env.JWT_SECRET || mongoose.connection.readyState !== 1) throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Sign-in is unavailable.')
    const input = credentials.safeParse(req.body)
    if (!input.success) throw new ApiError(400, 'INVALID_CREDENTIALS', 'Enter an email and a password of 8–72 bytes.')
    const { email, password } = input.data
    const users = mongoose.connection.db.collection('users')
    let id
    if (req.path === '/register') {
      await users.createIndex({ email: 1 }, { unique: true })
      try {
        const user = await users.insertOne({ email, role: 'FOUNDER', passwordHash: await bcrypt.hash(password, 12) })
        id = user.insertedId
      } catch (error) {
        if (error.code === 11000) throw new ApiError(409, 'EMAIL_IN_USE', 'This email is already registered.')
        throw error
      }
    } else {
      const user = await users.findOne({ email, role: 'FOUNDER' })
      if (!user || !await bcrypt.compare(password, user.passwordHash)) throw new ApiError(401, 'INVALID_LOGIN', 'Email or password is incorrect.')
      id = user._id
    }
    res.set('Cache-Control', 'no-store')
    return send(res, { accessToken: jwt.sign({ role: 'FOUNDER' }, env.JWT_SECRET, { algorithm: 'HS256', subject: id.toString(), expiresIn: '1h' }) })
  })
  return router
}
