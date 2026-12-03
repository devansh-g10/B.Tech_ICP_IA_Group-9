import { v2 as cloudinary } from 'cloudinary'
import { ApiError } from '../utils/http.js'

export function createDeckStorage(env) {
  const url = env.CLOUDINARY_URL ? new URL(env.CLOUDINARY_URL) : null
  const config = url && {
    cloud_name: url.hostname,
    api_key: decodeURIComponent(url.username),
    api_secret: decodeURIComponent(url.password),
    resource_type: 'raw',
    type: 'authenticated',
    timeout: 15000,
  }
  function requireConfig() {
    if (!config) throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'Private deck storage is unavailable.')
  }

  return {
    upload(buffer, asset) {
      requireConfig()
      return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          ...config, public_id: asset, overwrite: false, use_filename: false,
        }, (error, result) => {
          if (error || result?.public_id !== asset) {
            reject(new ApiError(502, 'DECK_UPLOAD_FAILED', 'The deck could not be stored. Try again.'))
          } else {
            resolve()
          }
        })
        stream.on('error', () => reject(new ApiError(502, 'DECK_UPLOAD_FAILED', 'The deck could not be stored. Try again.')))
        stream.end(buffer)
      })
    },
    async download(asset) {
      requireConfig()
      try {
        const signedUrl = cloudinary.utils.private_download_url(asset, undefined, {
          ...config, expires_at: Math.floor(Date.now() / 1000) + 60,
        })
        const response = await fetch(signedUrl, { signal: AbortSignal.timeout(15000) })
        if (!response.ok || !response.body) throw new Error('Deck unavailable')
        return response.body
      } catch {
        throw new ApiError(502, 'DECK_DOWNLOAD_FAILED', 'The stored deck is temporarily unavailable.')
      }
    },
    async remove(asset) {
      requireConfig()
      const { result } = await cloudinary.uploader.destroy(asset, { ...config, invalidate: true })
      if (result !== 'ok' && result !== 'not found') throw new Error('Deck cleanup failed')
    },
  }
}

