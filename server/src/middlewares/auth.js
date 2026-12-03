import { findSessionUser, verifyAccountToken, verifyAudienceToken } from '../services/auth.js'
import { Event } from '../models/index.js'
import { ApiError } from '../utils/http.js'

export const accountCookie = 'arena_session'
export const audienceCookie = 'arena_audience'

export function authenticate(secret) {
  return async (req, res, next) => {
    const claims = verifyAccountToken(req.cookies[accountCookie], secret)
    req.user = await findSessionUser(claims)
    if (!req.user) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.')
    next()
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.'))
    if (!roles.includes(req.user.role)) return next(new ApiError(403, 'FORBIDDEN', 'Your role cannot access this resource.'))
    next()
  }
}

export function requireOwner(user, ownerId) {
  if (!user) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.')
  if (user.id !== String(ownerId)) throw new ApiError(403, 'FORBIDDEN', 'This resource belongs to another account.')
}

export function requireAudience(secret) {
  return async (req, res, next) => {
    const claims = verifyAudienceToken(req.cookies[audienceCookie], secret)
    if (!claims) throw new ApiError(401, 'AUDIENCE_REQUIRED', 'Join the event with a valid code.')
    req.audienceEvent = await Event.findOne({ _id: claims.eventId, status: 'live' })
    if (!req.audienceEvent) throw new ApiError(404, 'EVENT_UNAVAILABLE', 'This event is no longer live.')
    next()
  }
}
