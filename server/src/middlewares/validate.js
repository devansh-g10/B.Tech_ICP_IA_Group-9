import { ApiError } from '../utils/http.js'

export function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body)
    if (!result.success) {
      const details = result.error.issues.map(({ path, message }) => ({ field: path.join('.'), message }))
      return next(new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', details))
    }
    req.validated = result.data
    next()
  }
}
