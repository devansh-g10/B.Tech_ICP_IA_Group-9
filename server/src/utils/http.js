export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message)
    Object.assign(this, { status, code, details })
  }
}

export function send(res, data, status = 200) {
  return res.status(status).json({ success: true, data })
}
