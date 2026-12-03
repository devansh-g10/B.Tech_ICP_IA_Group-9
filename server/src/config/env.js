import 'dotenv/config'
import { z } from 'zod'

const httpOrigin = z.url().refine((value) => {
  const url = new URL(value)
  return ['http:', 'https:'].includes(url.protocol) && url.origin === value
}, 'Use an exact HTTP origin without a trailing slash')

const optionalValue = (schema) => z.preprocess((value) => value === '' ? undefined : value, schema.optional())
const cloudinaryUrl = z.url().refine((value) => {
  const url = new URL(value)
  return url.protocol === 'cloudinary:' && Boolean(url.username && url.password && url.hostname)
})

const schema = z.object({
  AI_QUESTION_LIMIT: z.coerce.number().int().min(1).max(15).default(10),
  AI_PITCH_TOKEN_BUDGET: z.coerce.number().int().positive().default(450000),
  AI_EVENT_TOKEN_BUDGET: z.coerce.number().int().positive().default(2500000),
  ARENA_TRACE_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  LANGSMITH_API_KEY: optionalValue(z.string().trim().min(1)),
  LANGSMITH_PROJECT: z.string().trim().min(1).default('shark-tank-arena'),
  GEMINI_API_KEY: optionalValue(z.string().trim().min(1)),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.8-flash'),
  CLOUDINARY_URL: optionalValue(cloudinaryUrl),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLIENT_ORIGIN: httpOrigin,
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//),
  JWT_SECRET: z.string().min(32),
  TRUST_PROXY_HOPS: z.coerce.number().int().nonnegative().default(0),
})

export function readEnv() {
  const result = schema.safeParse(process.env)
  if (!result.success) {
    throw new Error('Invalid environment variables: ' + result.error.issues.map((issue) => issue.path.join('.')).join(', '))
  }
  return result.data
}
