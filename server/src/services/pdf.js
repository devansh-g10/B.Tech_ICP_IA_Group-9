import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ApiError } from '../utils/http.js'

export const maxPdfBytes = 15 * 1024 * 1024
const parserPath = fileURLToPath(new URL('./pdfWorker.js', import.meta.url))
const unreadable = 'This PDF could not be read. Upload an unencrypted, undamaged PDF.'

export function extractPdfText(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > maxPdfBytes || !/^%PDF-\d\.\d/.test(buffer.subarray(0, 8).toString('ascii'))) {
    throw new ApiError(422, 'INVALID_PDF', 'Upload a valid PDF up to 15 MB.')
  }

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=128', parserPath], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},
      windowsHide: true,
    })
    let output = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { output += chunk })
    const fail = (message) => reject(new ApiError(422, 'UNREADABLE_PDF', message))
    const timer = setTimeout(() => {
      child.kill()
      fail('The PDF took too long to read. Try a simpler PDF.')
    }, 10000)

    child.on('error', () => {
      clearTimeout(timer)
      fail(unreadable)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) return fail(unreadable)
      try {
        const { problem, text } = JSON.parse(output)
        if (problem || typeof text !== 'string') return fail(problem || unreadable)
        return resolve(text)
      } catch {
        return fail(unreadable)
      }
    })
    child.stdin.on('error', () => { /* The child exit handler reports the failure. */ })
    child.stdin.end(buffer)
  })
}

