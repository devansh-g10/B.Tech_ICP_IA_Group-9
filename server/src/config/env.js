import 'dotenv/config'
import { z } from 'zod'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLIENT_ORIGIN: z.url().refine((value) => {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value
  }).default('http://localhost:5173'),
  TRUST_PROXY_HOPS: z.coerce.number().int().nonnegative().default(0),
  JWT_SECRET: z.preprocess((value) => value || undefined, z.string().min(32).optional()),
  GEMINI_API_KEY: z.string().optional(),
  CLOUDINARY_URL: z.preprocess(value => value || undefined, z.url().startsWith('cloudinary://').optional()),
  GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
  MONGODB_URI: z.preprocess(
    (value) => value?.trim() || undefined,
    z.string().regex(/^mongodb(?:\+srv)?:\/\//).optional(),
  ),
})

export function readEnv() {
  const result = schema.safeParse(process.env)
  if (!result.success) {
    throw new Error('Invalid environment variables: ' + result.error.issues.map(({ path }) => path.join('.')).join(', '))
  }
  return result.data
}
