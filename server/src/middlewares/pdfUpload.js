import { promisify } from 'node:util'
import multer from 'multer'
import { maxPdfBytes } from '../services/pdf.js'
import { ApiError } from '../utils/http.js'

const receive = promisify(multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxPdfBytes + 1, files: 1, fields: 0, parts: 2 },
  fileFilter(req, file, callback) {
    const pdf = file.mimetype === 'application/pdf' && /\.pdf$/i.test(file.originalname)
    callback(pdf ? null : new ApiError(415, 'PDF_REQUIRED', 'Select a PDF file.'), pdf)
  },
}).single('deck'))

export async function readDeckUpload(req, res) {
  try {
    await receive(req, res)
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error.code === 'LIMIT_FILE_SIZE') throw new ApiError(413, 'DECK_TOO_LARGE', 'The PDF must be 15 MB or smaller.')
    throw new ApiError(400, 'INVALID_UPLOAD', 'Upload one PDF using the deck field.')
  }
  if (!req.file) throw new ApiError(400, 'DECK_REQUIRED', 'Select a PDF file.')
  if (req.file.size > maxPdfBytes) throw new ApiError(413, 'DECK_TOO_LARGE', 'The PDF must be 15 MB or smaller.')
  return req.file
}

