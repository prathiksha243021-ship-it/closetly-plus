import assert from 'node:assert/strict'
import test from 'node:test'
import { detectImageMimeType, isSupportedImageUpload } from './imageValidation.js'

test('detects supported image types from file signatures', () => {
  assert.equal(detectImageMimeType(Buffer.from([0xff, 0xd8, 0xff, 0x00])), 'image/jpeg')
  assert.equal(detectImageMimeType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png')
  assert.equal(detectImageMimeType(Buffer.from('RIFF0000WEBP')), 'image/webp')
  assert.equal(detectImageMimeType(Buffer.from('<script>')), '')
})

test('accepts supported upload MIME types or extensions for signature validation', () => {
  assert.equal(isSupportedImageUpload({ mimetype: 'image/jpeg', originalname: 'photo.bin' }), true)
  assert.equal(isSupportedImageUpload({ mimetype: 'image/jpg', originalname: 'photo.jpg' }), true)
  assert.equal(isSupportedImageUpload({ mimetype: 'application/octet-stream', originalname: 'photo.webp' }), true)
  assert.equal(isSupportedImageUpload({ mimetype: 'text/html', originalname: 'photo.html' }), false)
})
