import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { randomUUID } from 'node:crypto'
import { Event, Session, User } from '../models/index.js'
import { ApiError } from '../utils/http.js'

export const PASSWORD_ROUNDS = 12
export const sessionSeconds = 8 * 60 * 60
export const audienceSeconds = 2 * 60 * 60
const issuer = 'shark-tank-arena'
const dummyHash = bcrypt.hash(randomUUID(), PASSWORD_ROUNDS)
const objectId = /^[a-f\d]{24}$/i

export function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role }
}

export async function register({ password, ...attributes }) {
  try {
    return await User.create({ ...attributes, passwordHash: await bcrypt.hash(password, PASSWORD_ROUNDS) })
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, 'EMAIL_EXISTS', 'An account already uses this email.')
    throw error
  }
}

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash')
  const matches = await bcrypt.compare(password, user?.passwordHash ?? await dummyHash)
  if (!user || !matches) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
  return user
}

export async function createSession(user, secret) {
  const session = await Session.create({ user: user.id, expiresAt: new Date(Date.now() + sessionSeconds * 1000) })
  return jwt.sign({}, secret, {
    issuer, audience: 'account', algorithm: 'HS256', subject: user.id, jwtid: session.id, expiresIn: sessionSeconds,
  })
}

export function verifyAccountToken(token, secret) {
  try {
    const claims = jwt.verify(token, secret, { issuer, audience: 'account', algorithms: ['HS256'] })
    if (objectId.test(claims.sub) && objectId.test(claims.jti)) return claims
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error
  }
  return null
}

export async function findSessionUser(claims) {
  if (!claims) return null
  const session = await Session.findOne({ _id: claims.jti, user: claims.sub, expiresAt: { $gt: new Date() } })
  return session ? User.findById(claims.sub) : null
}

export async function revokeSession(claims) {
  if (claims) await Session.deleteOne({ _id: claims.jti, user: claims.sub })
}

export async function joinEvent(code, secret) {
  const event = await Event.findOne({ code, status: 'live' })
  if (!event) throw new ApiError(404, 'EVENT_UNAVAILABLE', 'No live event matches that code.')
  const token = jwt.sign({ role: 'audience', eventId: event.id }, secret, {
    issuer, audience: 'event', algorithm: 'HS256', subject: randomUUID(), expiresIn: audienceSeconds,
  })
  return { token, event: { id: event.id, title: event.title } }
}

export function verifyAudienceToken(token, secret) {
  try {
    const claims = jwt.verify(token, secret, { issuer, audience: 'event', algorithms: ['HS256'] })
    if (claims.role === 'audience' && objectId.test(claims.eventId)) return claims
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error
  }
  return null
}
