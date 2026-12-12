import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import test from 'node:test'
import handler, { closeCachedStore } from '../api/index.js'
import { createApp } from './app.js'

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

async function withServer(app, run) {
  const server = app.listen(0)
  await once(server, 'listening')
  const address = server.address()
  try {
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    server.closeAllConnections()
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
    await app.locals.store.dropDatabase()
    await app.locals.store.close()
  }
}

function createUpload(body, type = 'image/png', filename = 'clothing.png') {
  const form = new FormData()
  form.append('images', new Blob([body], { type }), filename)
  form.append('photoIds', 'photo-1')
  return form
}

async function registerCookie(url, email = 'vision-user@example.com') {
  const password = 'Password123!'
  const regRes = await fetch(`${url}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Vision User', email, password, gender: 'Prefer not to say' }),
  })
  assert.equal(regRes.status, 201)
  const loginRes = await fetch(`${url}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  assert.equal(loginRes.status, 200)
  return (loginRes.headers.get('set-cookie') || '').split(';')[0]
}

test('requires authentication for vision endpoints', async () => {
  const app = createApp({ apiKey: 'test-key' })
  await withServer(app, async (url) => {
    const analyzeRes = await fetch(`${url}/api/vision/analyze`, {
      method: 'POST',
      body: createUpload(pngSignature),
    })
    assert.equal(analyzeRes.status, 401)

    const selectRes = await fetch(`${url}/api/vision/select-best-outfit`, {
      method: 'POST',
      body: new FormData(),
    })
    assert.equal(selectRes.status, 401)
  })
})

test('reports missing Gemini configuration without accepting photo uploads', async () => {
  const app = createApp()
  await withServer(app, async (url) => {
    const cookie = await registerCookie(url)
    const response = await fetch(`${url}/api/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: createUpload(pngSignature),
    })
    const result = await response.json()

    assert.equal(response.status, 503)
    assert.match(result.error, /GEMINI_API_KEY/)
  })
})

test('validates image signatures and passes valid in-memory images to the analyzer', async () => {
  let analyzed = false
  const app = createApp({
    apiKey: 'test-key-not-returned',
    visionAnalyzer: async ({ files, photoIds }) => {
      analyzed = true
      assert.equal(files[0].detectedMimeType, 'image/png')
      assert.deepEqual(photoIds, ['photo-1'])
      return [{ photoId: 'photo-1', category: 'Tops' }]
    },
  })

  await withServer(app, async (url) => {
    const cookie = await registerCookie(url)
    const invalidResponse = await fetch(`${url}/api/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: createUpload(Buffer.from('<html>not an image</html>')),
    })
    assert.equal(invalidResponse.status, 400)
    assert.equal(analyzed, false)

    const validResponse = await fetch(`${url}/api/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: createUpload(pngSignature),
    })
    const result = await validResponse.json()

    assert.equal(validResponse.status, 200)
    assert.equal(analyzed, true)
    assert.deepEqual(result.items, [{ photoId: 'photo-1', category: 'Tops' }])
    assert.equal(JSON.stringify(result).includes('test-key-not-returned'), false)
  })
})

test('rejects oversized image uploads before analysis', async () => {
  let analyzed = false
  const app = createApp({
    apiKey: 'test-key',
    visionAnalyzer: async () => {
      analyzed = true
      return []
    },
  })
  const oversizedImage = Buffer.alloc(5 * 1024 * 1024 + 1)
  pngSignature.copy(oversizedImage)

  await withServer(app, async (url) => {
    const cookie = await registerCookie(url)
    const response = await fetch(`${url}/api/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: createUpload(oversizedImage),
    })
    assert.equal(response.status, 413)
    assert.equal(analyzed, false)
  })
})

test('returns HTTP 429 with retry guidance when Gemini free-tier quota is exceeded', async () => {
  const app = createApp({
    apiKey: 'test-key-not-exposed',
    visionAnalyzer: async () => {
      const error = new Error('Quota exceeded for ?key=AIzaSyTestSecret123456. Please retry in 42s.')
      error.status = 429
      throw error
    },
  })

  await withServer(app, async (url) => {
    const cookie = await registerCookie(url)
    const response = await fetch(`${url}/api/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: createUpload(pngSignature),
    })
    const result = await response.json()

    assert.equal(response.status, 429)
    assert.equal(response.headers.get('retry-after'), '42')
    assert.equal(result.code, 'QUOTA_EXCEEDED')
    assert.equal(result.retryAfterSeconds, 42)
    assert.match(result.error, /42 seconds/)
    assert.equal(JSON.stringify(result).includes('AIzaSyTestSecret123456'), false)
    assert.equal(JSON.stringify(result).includes('test-key-not-exposed'), false)
  })
})

test('accepts valid PNG signature when uploaded as application/octet-stream with .png extension', async () => {
  const app = createApp({
    apiKey: 'test-key',
    visionAnalyzer: async ({ files }) => {
      assert.equal(files[0].detectedMimeType, 'image/png')
      return [{ photoId: 'photo-1', category: 'Tops' }]
    },
  })

  await withServer(app, async (url) => {
    const cookie = await registerCookie(url)
    const response = await fetch(`${url}/api/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: createUpload(pngSignature, 'application/octet-stream', 'top.png'),
    })
    assert.equal(response.status, 200)
  })
})

test('returns a sanitized error when the vision provider fails', async () => {
  const app = createApp({
    apiKey: 'test-key',
    visionAnalyzer: async () => {
      throw new Error('provider internal response with secret details')
    },
  })

  await withServer(app, async (url) => {
    const cookie = await registerCookie(url)
    const response = await fetch(`${url}/api/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: createUpload(pngSignature),
    })
    const result = await response.json()

    assert.equal(response.status, 502)
    assert.match(result.error, /could not analyze/)
    assert.equal(JSON.stringify(result).includes('secret details'), false)
  })
})

test('select-best-outfit validates signatures, requires top and pant, and returns single visual selection', async () => {
  const itemsPayload = [
    { id: 't1', label: 'Top 1', category: 'Tops' },
    { id: 't2', label: 'Top 2', category: 'Tops' },
    { id: 't3', label: 'Top 3', category: 'Tops' },
    { id: 'p1', label: 'Pant 1', category: 'Bottoms' },
    { id: 'p2', label: 'Pant 2', category: 'Bottoms' },
  ]

  const app = createApp({
    apiKey: 'test-key-not-returned',
    visionSelector: async ({ files, items }) => {
      assert.equal(files.length, 5)
      assert.equal(items.length, 5)
      assert.ok(files.every((file) => file.detectedMimeType === 'image/png'))
      return {
        topId: 't2',
        pantId: 'p2',
        topLabel: 'Top 2',
        pantLabel: 'Pant 2',
        combinedLabel: 'Top 2 + Pant 2',
        explanation: 'Top 2 and Pant 2 work harmoniously.',
        reasons: ['Balanced colours', 'Cohesive style'],
        score: 92,
        comparedCount: 6,
      }
    },
  })

  await withServer(app, async (url) => {
    const cookie = await registerCookie(url)
    const missingPantForm = new FormData()
    missingPantForm.append('images', new Blob([pngSignature], { type: 'image/png' }), 'img1.png')
    missingPantForm.append('items', JSON.stringify([{ id: 't1', label: 'Top 1', category: 'Tops' }]))
    const missingPantRes = await fetch(`${url}/api/vision/select-best-outfit`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: missingPantForm,
    })
    assert.equal(missingPantRes.status, 400)

    const validForm = new FormData()
    itemsPayload.forEach((_, idx) => {
      validForm.append('images', new Blob([pngSignature], { type: 'image/png' }), `img-${idx + 1}.png`)
    })
    validForm.append('items', JSON.stringify(itemsPayload))

    const res = await fetch(`${url}/api/vision/select-best-outfit`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: validForm,
    })
    const result = await res.json()
    assert.equal(res.status, 200)
    assert.equal(result.combinedLabel, 'Top 2 + Pant 2')
    assert.equal(result.comparedCount, 6)
  })
})

test('handles proxy X-Forwarded-For headers and Vercel API handler routing cleanly', async () => {
  const prevUri = process.env.MONGODB_URI
  const prevVercel = process.env.VERCEL
  delete process.env.MONGODB_URI
  delete process.env.VERCEL
  const server = http.createServer(handler)
  server.listen(0)
  await once(server, 'listening')
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}`

  try {
    const missingDbRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.42',
      },
      body: JSON.stringify({ name: 'Pranav', email: 'pranav@example.com', password: 'Password123!', gender: 'Men' }),
    })
    assert.equal(missingDbRes.status, 503)
    const missingDbBody = await missingDbRes.json()
    assert.equal(missingDbBody.code, 'DATABASE_NOT_CONFIGURED')

    process.env.VERCEL = '1'
    process.env.MONGODB_URI = 'mongodb://localhost:27017/'
    const localhostDbRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.42',
      },
      body: JSON.stringify({ name: 'Pranav', email: 'pranav@example.com', password: 'Password123!', gender: 'Men' }),
    })
    assert.equal(localhostDbRes.status, 503)
    const localhostDbBody = await localhostDbRes.json()
    assert.equal(localhostDbBody.code, 'DATABASE_LOCALHOST_UNREACHABLE')
    delete process.env.VERCEL

    const testDbName = `closetly_vercel_test_${Date.now()}`
    process.env.MONGODB_URI = `mongodb://localhost:27017/${testDbName}`

    const registerRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.42',
      },
      body: JSON.stringify({ name: 'Pranav', email: 'pranav@example.com', password: 'Password123!', gender: 'Men' }),
    })
    assert.equal(registerRes.status, 201)
    const registerBody = await registerRes.json()
    assert.equal(registerBody.user.email, 'pranav@example.com')

    const { createStore } = await import('./db.js')
    const cleanupStore = createStore({ dbName: testDbName, seedInitialProducts: false })
    await cleanupStore.dropDatabase()
    await cleanupStore.close()
  } finally {
    if (prevUri === undefined) delete process.env.MONGODB_URI
    else process.env.MONGODB_URI = prevUri
    if (prevVercel === undefined) delete process.env.VERCEL
    else process.env.VERCEL = prevVercel
    server.closeAllConnections()
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    await closeCachedStore()
  }
})
