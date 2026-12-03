import { ApiError } from '../../utils/http.js'

const blockedTerms = /\b(idiot|stupid|moron|loser|scam|trash|worthless|dumb|shut up)\b/i

export function moderateInput(text, maxLength = 6000) {
  if (typeof text !== 'string') throw new ApiError(400, 'INVALID_INPUT', 'Provide valid text input.')
  const cleaned = text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim()
  if (!cleaned || cleaned.length > maxLength) {
    throw new ApiError(400, 'INVALID_INPUT', 'Text must be between 1 and ' + maxLength + ' characters.')
  }
  if (blockedTerms.test(cleaned)) {
    throw new ApiError(422, 'MODERATION_BLOCKED', 'Keep stage messages professional and constructive.')
  }
  return cleaned
}

export function sanitizeOutput(text) {
  if (typeof text !== 'string') return ''
  return text.replace(blockedTerms, '[redacted]').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim()
}
