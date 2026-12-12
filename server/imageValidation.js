const MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
const GENERIC_UPLOAD_MIME_TYPES = new Set(['', 'application/octet-stream'])
const EXTENSIONS = /\.(jpe?g|png|webp)$/i

export function detectImageMimeType(buffer) {
  if (!Buffer.isBuffer(buffer)) return ''

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png'
  }
  if (
    buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp'
  }
  return ''
}

export function isSupportedImageUpload(file) {
  const mimeType = String(file?.mimetype || '').toLowerCase()
  const hasSupportedExtension = EXTENSIONS.test(file?.originalname || '')
  if (MIME_TYPES.has(mimeType)) return true
  return GENERIC_UPLOAD_MIME_TYPES.has(mimeType) && hasSupportedExtension
}
