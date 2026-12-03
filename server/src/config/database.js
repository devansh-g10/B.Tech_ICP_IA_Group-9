import mongoose from 'mongoose'

mongoose.set('bufferTimeoutMS', 5000)

export function connectDatabase(uri, options = {}) {
  return mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, ...options })
}
