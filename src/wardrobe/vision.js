import { loadCachedVisionAnalysis, saveCachedVisionAnalyses } from './storage.js'

const MAX_IMAGES_PER_REQUEST = 5
const MAX_PARALLEL_ANALYZE_BATCHES = 2
const SUPPORTED_CATEGORIES = new Set(['Tops', 'Bottoms', 'Dresses', 'Outerwear', 'Shoes', 'Bags', 'Accessories'])
const preparedImageCache = new WeakMap()
const fingerprintCache = new WeakMap()
const inFlightBestOutfitRequests = new Map()
const inFlightAnalyzeRequests = new Map()

export function hasRequiredClothingMetadata(item) {
  if (!item || !SUPPORTED_CATEGORIES.has(item.category)) return false
  const colour = String(item.colour || '').trim()
  const pattern = String(item.pattern || '').trim()
  const style = String(item.style || '').trim()
  return Boolean(
    colour && colour !== 'Unknown'
    && pattern && pattern !== 'Unknown'
    && style && style !== 'Unknown',
  )
}

function extensionForUpload(blob, fileName = '') {
  const mime = String(blob?.type || '').toLowerCase()
  if (mime === 'image/png') return 'png'
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg'
  const match = String(fileName).match(/\.(jpe?g|png|webp)$/i)
  return match ? match[1].toLowerCase() : 'jpg'
}

async function fingerprintBlob(blob) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Secure photo analysis is unavailable in this browser. Use HTTPS or localhost and try again.')
  }
  const existing = fingerprintCache.get(blob)
  if (existing) return existing

  const promise = blob.arrayBuffer()
    .then((buffer) => crypto.subtle.digest('SHA-256', buffer))
    .then((digest) => [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join(''))
    .catch((error) => {
      fingerprintCache.delete(blob)
      throw error
    })
  fingerprintCache.set(blob, promise)
  return promise
}

async function parseErrorResponse(response, fallbackMessage) {
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('The photo-analysis service returned an unreadable response. Please try again.')
  }
  if (!response.ok) {
    const error = new Error(payload.error || fallbackMessage)
    error.status = response.status
    error.code = payload.code
    error.retryAfterSeconds = payload.retryAfterSeconds
    throw error
  }
  return payload
}

export async function prepareImageForVision(blob, { maxDimension = 768, quality = 0.8 } = {}) {
  const skipBytesThreshold = 120 * 1024
  if (
    !blob
    || typeof globalThis.createImageBitmap !== 'function'
    || typeof document === 'undefined'
  ) {
    return blob
  }

  const cachedPromise = preparedImageCache.get(blob)
  if (cachedPromise && maxDimension === 768 && quality === 0.8) {
    return cachedPromise
  }

  const work = (async () => {
    let bitmap
    try {
      bitmap = await globalThis.createImageBitmap(blob)
      const longestEdge = Math.max(bitmap.width, bitmap.height)
      if (longestEdge <= maxDimension && blob.size <= skipBytesThreshold) {
        return blob
      }
      const scale = Math.min(1, maxDimension / Math.max(1, longestEdge))
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) return blob
      // Paint white background so PNGs with transparency compress cleanly to JPEG without black fringes.
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      context.drawImage(bitmap, 0, 0, width, height)
      const resized = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (!resized) return blob
      return resized.size < blob.size || longestEdge > maxDimension ? resized : blob
    } catch {
      return blob
    } finally {
      bitmap?.close?.()
    }
  })()

  if (maxDimension === 768 && quality === 0.8) {
    preparedImageCache.set(blob, work)
  }
  return work
}

async function requestAnalysis(batch) {
  const formData = new FormData()
  const preparedBlobs = await Promise.all(batch.map(({ blob }) => prepareImageForVision(blob)))
  batch.forEach(({ id, fileName }, index) => {
    const blob = preparedBlobs[index]
    const ext = extensionForUpload(blob, fileName)
    formData.append('images', blob, `clothing-photo-${index + 1}.${ext}`)
    formData.append('photoIds', id)
  })

  const response = await fetch('/api/vision/analyze', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  })
  const payload = await parseErrorResponse(response, 'Gemini could not analyze these photos. Please try again.')
  if (!Array.isArray(payload.items) || typeof payload.model !== 'string') {
    throw new Error('The photo-analysis service returned incomplete results. Please try again.')
  }
  const expectedIds = new Set(batch.map((photo) => photo.id))
  const returnedIds = new Set(payload.items.map((item) => item.photoId))
  if (
    returnedIds.size !== batch.length
    || [...expectedIds].some((id) => !returnedIds.has(id))
  ) {
    throw new Error('The photo-analysis service returned mismatched photos. Please try again.')
  }
  return { items: payload.items, model: payload.model }
}

export async function analyzePhotoEntries(userId, entries, onProgress = () => {}) {
  if (!entries.length) {
    onProgress(0, 0)
    return new Map()
  }

  const fingerprints = await Promise.all(entries.map(async (entry) => ({
    ...entry,
    fingerprint: await fingerprintBlob(entry.blob),
  })))
  const cachedRecords = await Promise.all(fingerprints.map(({ fingerprint }) => (
    loadCachedVisionAnalysis(userId, fingerprint)
  )))
  const analyses = new Map()
  let completed = 0

  fingerprints.forEach((entry, index) => {
    const cached = cachedRecords[index]
    if (!cached?.analysis?.category) return
    analyses.set(entry.id, { ...cached.analysis, photoId: entry.id })
    completed += 1
  })
  onProgress(completed, fingerprints.length)

  const missingByFingerprint = new Map()
  fingerprints.forEach((entry, index) => {
    if (cachedRecords[index]?.analysis?.category) return
    const duplicates = missingByFingerprint.get(entry.fingerprint) || []
    duplicates.push(entry)
    missingByFingerprint.set(entry.fingerprint, duplicates)
  })
  const missing = [...missingByFingerprint.values()].map((entriesForImage) => entriesForImage[0])
  const cachedHitCount = completed
  if (missing.length) {
    onProgress(completed, fingerprints.length, {
      cachedCount: cachedHitCount,
      inFlightTarget: Math.min(fingerprints.length, completed + Math.min(MAX_IMAGES_PER_REQUEST, missing.length)),
    })
  }

  const batches = []
  for (let offset = 0; offset < missing.length; offset += MAX_IMAGES_PER_REQUEST) {
    batches.push(missing.slice(offset, offset + MAX_IMAGES_PER_REQUEST))
  }

  let abortError = null
  for (let i = 0; i < batches.length; i += MAX_PARALLEL_ANALYZE_BATCHES) {
    if (abortError) break
    const batchSlice = batches.slice(i, i + MAX_PARALLEL_ANALYZE_BATCHES)
    const sliceResults = await Promise.all(batchSlice.map(async (batch) => {
      if (abortError) return null
      const batchRequestKey = `${userId}:${batch.map((entry) => entry.fingerprint).sort().join('|')}`
      let pendingRequest = inFlightAnalyzeRequests.get(batchRequestKey)
      if (!pendingRequest) {
        pendingRequest = requestAnalysis(batch).finally(() => {
          inFlightAnalyzeRequests.delete(batchRequestKey)
        })
        inFlightAnalyzeRequests.set(batchRequestKey, pendingRequest)
      }
      const { items, model } = await pendingRequest
      return { batch, items, model }
    }).map((promise) => promise.catch((error) => {
      abortError = abortError || error
      return null
    })))

    if (abortError) {
      throw abortError
    }

    for (const outcome of sliceResults) {
      if (!outcome) continue
      const { batch, items, model } = outcome
      const itemById = new Map(items.map((item) => [item.photoId, item]))
      const cacheRecords = batch
        .map((entry) => {
          const analysis = itemById.get(entry.id)
          if (!analysis?.category || analysis.category === 'Unknown') return null
          return {
            fingerprint: entry.fingerprint,
            analysis: Object.fromEntries(
              Object.entries(analysis).filter(([key]) => key !== 'photoId'),
            ),
            model,
          }
        })
        .filter(Boolean)
      if (cacheRecords.length) {
        await saveCachedVisionAnalyses(userId, cacheRecords)
      }
      batch.forEach((entry) => {
        const analysis = itemById.get(entry.id)
        const duplicates = missingByFingerprint.get(entry.fingerprint) || []
        duplicates.forEach((duplicate) => {
          analyses.set(duplicate.id, { ...analysis, photoId: duplicate.id })
        })
      })
      completed += batch.reduce(
        (count, entry) => count + (missingByFingerprint.get(entry.fingerprint)?.length || 0),
        0,
      )
      onProgress(completed, fingerprints.length, {
        cachedCount: cachedHitCount,
        inFlightTarget: Math.min(fingerprints.length, completed),
      })
    }
  }

  return analyses
}

export async function selectBestOutfitFromVision(candidateItems, { occasion = '', season = '' } = {}) {
  const tops = candidateItems.filter((item) => item.category === 'Tops' && item.blob)
  const pants = candidateItems.filter((item) => item.category === 'Bottoms' && item.blob)
  if (!tops.length || !pants.length) {
    throw new Error('Upload at least one top and one pant so Visual AI can compare combinations.')
  }

  const comparisonItems = [...tops, ...pants]
  const fingerprints = await Promise.all(comparisonItems.map((item) => fingerprintBlob(item.blob)))
  const cacheKey = `${occasion}|${season}|${comparisonItems.map((item, idx) => `${item.id}:${fingerprints[idx]}`).join(';')}`
  if (inFlightBestOutfitRequests.has(cacheKey)) {
    return inFlightBestOutfitRequests.get(cacheKey)
  }

  const runSelection = (async () => {
    const formData = new FormData()
    const preparedBlobs = await Promise.all(comparisonItems.map((item) => prepareImageForVision(item.blob)))
    preparedBlobs.forEach((blob, index) => {
      const ext = extensionForUpload(blob)
      formData.append('images', blob, `garment-${index + 1}.${ext}`)
    })

    formData.append('items', JSON.stringify(comparisonItems.map((item) => ({
      id: item.id,
      label: item.stylistLabel || item.name,
      category: item.category,
      colour: item.colour || '',
      pattern: item.pattern || '',
      design: item.design || '',
      style: item.style || '',
      visualDescription: item.visualDescription || '',
    }))))
    if (occasion) formData.append('occasion', occasion)
    if (season) formData.append('season', season)

    const response = await fetch('/api/vision/select-best-outfit', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    })
    const payload = await parseErrorResponse(response, 'Gemini could not compare your outfit combinations right now. Please try again.')

    const topIds = new Set(tops.map((item) => item.id))
    const pantIds = new Set(pants.map((item) => item.id))
    if (!topIds.has(payload.topId) || !pantIds.has(payload.pantId) || !String(payload.explanation || '').trim()) {
      throw new Error('Visual AI returned an incomplete outfit comparison. Please try again.')
    }

    return payload
  })().finally(() => {
    inFlightBestOutfitRequests.delete(cacheKey)
  })

  inFlightBestOutfitRequests.set(cacheKey, runSelection)
  return runSelection
}

export async function completeLookFromVision(outfitPieces, { occasion = '', season = '' } = {}) {
  const piecesWithBlobs = outfitPieces.filter((piece) => piece?.blob)
  if (!piecesWithBlobs.length) {
    return { recommendations: [], model: '' }
  }

  const formData = new FormData()
  const preparedBlobs = await Promise.all(piecesWithBlobs.map((piece) => prepareImageForVision(piece.blob)))
  preparedBlobs.forEach((blob, index) => {
    const ext = extensionForUpload(blob)
    formData.append('images', blob, `outfit-piece-${index + 1}.${ext}`)
  })

  formData.append('outfitPieces', JSON.stringify(piecesWithBlobs.map((piece) => ({
    id: piece.id,
    label: piece.stylistLabel || piece.name,
    category: piece.category,
    colour: piece.colour || '',
    pattern: piece.pattern || '',
    design: piece.design || '',
    style: piece.style || '',
    visualDescription: piece.visualDescription || '',
  }))))
  if (occasion) formData.append('occasion', occasion)
  if (season) formData.append('season', season)

  const response = await fetch('/api/vision/complete-look', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  })
  const payload = await parseErrorResponse(response, 'Could not load Complete Your Look recommendations.')
  return {
    recommendations: Array.isArray(payload.recommendations) ? payload.recommendations : [],
    model: payload.model || '',
  }
}
