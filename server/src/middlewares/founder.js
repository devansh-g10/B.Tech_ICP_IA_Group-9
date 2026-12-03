import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { ApiError } from '../utils/http.js'

export function requireFounder(secret) {
  return (req, res, next) => {
    if (!secret) throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Access-token verification is not configured.')
    const match = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')
    let claims
    try {
      claims = jwt.verify(match?.[1], secret, { algorithms: ['HS256'] })
    } catch {
      throw new ApiError(401, 'UNAUTHENTICATED', 'A valid founder access token is required.')
    }
    if (!mongoose.isObjectIdOrHexString(claims.sub) || !Number.isFinite(claims.exp)) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Invalid access-token claims.')
    }
    if (claims.role !== 'FOUNDER') throw new ApiError(403, 'FORBIDDEN', 'Only founders can accept offers.')
    req.founderId = new mongoose.Types.ObjectId(claims.sub)
    next()
  }
}
