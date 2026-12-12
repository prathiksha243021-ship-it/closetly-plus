import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzePhotoEntries, hasRequiredClothingMetadata, selectBestOutfitFromVision } from './vision.js'

test('hasRequiredClothingMetadata skips wardrobe items that already have visual metadata', () => {
  assert.equal(hasRequiredClothingMetadata({
    category: 'Tops',
    colour: 'Ivory',
    pattern: 'Solid',
    style: 'Minimalist',
  }), true)

  assert.equal(hasRequiredClothingMetadata({
    category: 'Tops',
    colour: 'Ivory',
    pattern: '',
    style: 'Minimalist',
  }), false)

  assert.equal(hasRequiredClothingMetadata({
    category: 'Unknown',
    colour: 'Black',
    pattern: 'Solid',
    style: 'Classic',
  }), false)
})

test('analyzePhotoEntries deduplicates identical images and surfaces 429 quota errors without retrying', async () => {
  const store = new Map()
  const fakeDb = {
    objectStoreNames: { contains: () => true },
    transaction: () => {
      const tx = { oncomplete: null, onerror: null, onabort: null }
      let pending = 0
      let scheduledComplete = false
      const maybeComplete = () => {
        if (scheduledComplete || pending > 0) return
        scheduledComplete = true
        queueMicrotask(() => {
          if (pending === 0) tx.oncomplete?.()
          else scheduledComplete = false
        })
      }
      const trackRequest = (executor) => {
        pending += 1
        const req = { onsuccess: null, onerror: null, result: undefined }
        queueMicrotask(() => {
          try {
            req.result = executor()
            req.onsuccess?.({ target: req })
          } catch (error) {
            req.error = error
            req.onerror?.({ target: req })
          } finally {
            pending -= 1
            maybeComplete()
          }
        })
        return req
      }
      maybeComplete()
      return Object.assign(tx, {
        objectStore: () => ({
          get: (id) => trackRequest(() => store.get(id)),
          put: (value) => trackRequest(() => {
            store.set(value.id, value)
            return value.id
          }),
        }),
      })
    },
  }

  const originalWindow = globalThis.window
  const originalIndexedDB = globalThis.indexedDB
  const originalFetch = globalThis.fetch
  const mockIndexedDB = {
    open: () => {
      const req = { result: fakeDb, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null }
      queueMicrotask(() => req.onsuccess?.())
      return req
    },
  }
  globalThis.indexedDB = mockIndexedDB
  globalThis.window = { indexedDB: mockIndexedDB }

  let fetchCalls = 0
  try {
    globalThis.fetch = async () => {
      fetchCalls += 1
      return new Response(JSON.stringify({
        items: [{ photoId: 'stylist:1', category: 'Tops', colour: 'White', pattern: 'Solid', style: 'Classic', season: 'All Seasons', occasion: 'Casual', name: 'White Shirt', subcategory: 'Shirt', visualDescription: 'White shirt.', confidence: 0.9 }],
        model: 'gemini-3.1-flash-lite',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    const blob = new Blob(['same-image-bytes'], { type: 'image/png' })
    const result = await analyzePhotoEntries('user-1', [
      { id: 'stylist:1', blob, fileName: 'a.png' },
      { id: 'stylist:2', blob, fileName: 'b.png' },
    ])
    assert.equal(fetchCalls, 1)
    assert.equal(result.get('stylist:1').category, 'Tops')
    assert.equal(result.get('stylist:2').category, 'Tops')

    // Second run with same image hits IndexedDB cache with zero API requests
    const cachedResult = await analyzePhotoEntries('user-1', [
      { id: 'stylist:3', blob, fileName: 'c.png' },
    ])
    assert.equal(fetchCalls, 1)
    assert.equal(cachedResult.get('stylist:3').category, 'Tops')

    // New image hitting 429 surfaces quota error clearly and stops immediately
    globalThis.fetch = async () => {
      fetchCalls += 1
      return new Response(JSON.stringify({
        error: 'The free Gemini API quota has been reached. Please wait about 30 seconds before trying again.',
        code: 'QUOTA_EXCEEDED',
        retryAfterSeconds: 30,
      }), { status: 429, headers: { 'Content-Type': 'application/json' } })
    }
    const newBlob = new Blob(['different-image-bytes'], { type: 'image/png' })
    await assert.rejects(
      () => analyzePhotoEntries('user-1', [{ id: 'stylist:4', blob: newBlob, fileName: 'd.png' }]),
      (error) => error.status === 429 && error.code === 'QUOTA_EXCEEDED' && /30 seconds/.test(error.message),
    )
    assert.equal(fetchCalls, 2)
  } finally {
    globalThis.window = originalWindow
    globalThis.indexedDB = originalIndexedDB
    globalThis.fetch = originalFetch
  }
})

test('selectBestOutfitFromVision sends top and pant blobs to visual selector and throws on failure', async () => {
  const originalFetch = globalThis.fetch
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' })
  const candidates = [
    { id: 't1', stylistLabel: 'Top 1', category: 'Tops', colour: 'White', blob: pngBlob, fileName: 'pant_2_fake.png' },
    { id: 't2', stylistLabel: 'Top 2', category: 'Tops', colour: 'Black', blob: pngBlob, fileName: 'random.png' },
    { id: 'p1', stylistLabel: 'Pant 1', category: 'Bottoms', colour: 'Navy', blob: pngBlob, fileName: 'shirt_1.png' },
  ]

  try {
    let sentNames = []
    globalThis.fetch = async (url, init) => {
      assert.equal(url, '/api/vision/select-best-outfit')
      sentNames = init.body.getAll('images').map((file) => file.name)
      return new Response(JSON.stringify({
        topId: 't2',
        pantId: 'p1',
        topLabel: 'Top 2',
        pantLabel: 'Pant 1',
        combinedLabel: 'Top 2 + Pant 1',
        explanation: 'Top 2 and Pant 1 create a sharp minimalist look.',
        reasons: ['Balanced palette', 'Consistent minimalist lines'],
        score: 91,
        comparedCount: 2,
        model: 'gemini-3.5-flash',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    const best = await selectBestOutfitFromVision(candidates)
    assert.equal(best.combinedLabel, 'Top 2 + Pant 1')
    assert.ok(sentNames.every((name) => /^garment-\d+\.png$/.test(name)))

    // Never fabricate if backend fails
    globalThis.fetch = async () => new Response(JSON.stringify({
      error: 'Gemini could not analyze these photos right now.',
      code: 'VISION_PROVIDER_ERROR',
    }), { status: 502, headers: { 'Content-Type': 'application/json' } })

    await assert.rejects(
      () => selectBestOutfitFromVision(candidates),
      (error) => error.status === 502 && /could not analyze/.test(error.message),
    )

    // Parallel incremental analyzePhotoEntries sends only new uncached photos and reports progress
    const incrementalStore = new Map()
    const incrementalDb = {
      objectStoreNames: { contains: () => true },
      transaction: () => {
        const tx = { oncomplete: null, onerror: null, onabort: null }
        let pending = 0
        let scheduledComplete = false
        const maybeComplete = () => {
          if (scheduledComplete || pending > 0) return
          scheduledComplete = true
          queueMicrotask(() => {
            if (pending === 0) tx.oncomplete?.()
            else scheduledComplete = false
          })
        }
        const trackRequest = (executor) => {
          pending += 1
          const req = { onsuccess: null, onerror: null, result: undefined }
          queueMicrotask(() => {
            try {
              req.result = executor()
              req.onsuccess?.({ target: req })
            } catch (error) {
              req.error = error
              req.onerror?.({ target: req })
            } finally {
              pending -= 1
              maybeComplete()
            }
          })
          return req
        }
        maybeComplete()
        return Object.assign(tx, {
          objectStore: () => ({
            get: (id) => trackRequest(() => incrementalStore.get(id)),
            put: (value) => trackRequest(() => {
              incrementalStore.set(value.id, value)
              return value.id
            }),
          }),
        })
      },
    }
    const origW = globalThis.window
    const origI = globalThis.indexedDB
    const mockI = {
      open: () => {
        const req = { result: incrementalDb, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null }
        queueMicrotask(() => req.onsuccess?.())
        return req
      },
    }
    globalThis.indexedDB = mockI
    globalThis.window = { indexedDB: mockI }
    try {
      const sentPhotoBatches = []
      globalThis.fetch = async (_url, init) => {
        const ids = init.body.getAll('photoIds')
        sentPhotoBatches.push(ids)
        return new Response(JSON.stringify({
          items: ids.map((id) => ({
            photoId: id, category: 'Tops', colour: 'Ivory', pattern: 'Solid', style: 'Classic', season: 'All Seasons', occasion: 'Casual', name: 'Top', subcategory: 'Shirt', visualDescription: 'Ivory top', confidence: 0.9,
          })),
          model: 'gemini-3.5-flash',
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      const b1 = new Blob(['photo-one-bytes'], { type: 'image/png' })
      const b2 = new Blob(['photo-two-bytes'], { type: 'image/png' })
      const b3 = new Blob(['photo-three-bytes'], { type: 'image/png' })
      await analyzePhotoEntries('u-inc', [
        { id: 'p1', blob: b1, fileName: '1.png' },
        { id: 'p2', blob: b2, fileName: '2.png' },
      ])
      assert.deepEqual(sentPhotoBatches[0], ['p1', 'p2'])

      const progressEvents = []
      await analyzePhotoEntries('u-inc', [
        { id: 'p1', blob: b1, fileName: '1.png' },
        { id: 'p2', blob: b2, fileName: '2.png' },
        { id: 'p3', blob: b3, fileName: '3.png' },
      ], (completed, total, meta) => progressEvents.push({ completed, total, meta }))
      // Only the 1 newly added photo was sent to the API
      assert.deepEqual(sentPhotoBatches[1], ['p3'])
      assert.equal(progressEvents.some((e) => e.completed === 2 && e.total === 3), true)
      assert.equal(progressEvents[progressEvents.length - 1].completed, 3)
    } finally {
      globalThis.window = origW
      globalThis.indexedDB = origI
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})
