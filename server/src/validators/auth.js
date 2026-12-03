import { z } from 'zod'

export const emailAddress = z.string().trim().toLowerCase().max(254).pipe(z.email())
const fitsBcrypt = (value) => Buffer.byteLength(value, 'utf8') <= 72
export const newPassword = z.string().min(12).max(72).refine(fitsBcrypt, 'Use at most 72 UTF-8 bytes')
const password = z.string().min(1).max(72).refine(fitsBcrypt, 'Use at most 72 UTF-8 bytes')

export const registration = z.strictObject({
  name: z.string().trim().min(2).max(80), email: emailAddress, password: newPassword, role: z.enum(['founder', 'host']),
})
export const login = z.strictObject({ email: emailAddress, password })
export const join = z.strictObject({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,12}$/) })
