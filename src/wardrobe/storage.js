const DATABASE_NAME = 'closetly-plus-wardrobe'
const DATABASE_VERSION = 2
const STORE_ITEMS = 'items'
const STORE_PHOTOS = 'photos'
const STORE_OUTFITS = 'outfits'
const STORE_VISION_ANALYSES = 'visionAnalyses'
const PROFILE_KEY = 'closetly-plus:local-profile-id'

let databasePromise

function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function temporaryOutfitPieces(outfit) {
  if (outfit.temporaryPieces?.length) return outfit.temporaryPieces
  return outfit.temporaryPiece ? [outfit.temporaryPiece] : []
}

export function getLocalProfileId() {
  try {
    let profileId = localStorage.getItem(PROFILE_KEY)
    if (!profileId) {
      profileId = createId()
      localStorage.setItem(PROFILE_KEY, profileId)
    }
    return profileId
  } catch {
    throw new Error('Closetly could not create a private local profile. Please enable browser storage and try again.')
  }
}

function openDatabase() {
  if (!('indexedDB' in window)) {
    return Promise.reject(new Error('This browser does not support local wardrobe storage. Try a current version of Chrome, Firefox, Safari, or Edge.'))
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)

      request.onupgradeneeded = () => {
        const database = request.result
        if (!database.objectStoreNames.contains(STORE_ITEMS)) {
          const items = database.createObjectStore(STORE_ITEMS, { keyPath: 'id' })
          items.createIndex('userId', 'userId', { unique: false })
        }
        if (!database.objectStoreNames.contains(STORE_PHOTOS)) {
          const photos = database.createObjectStore(STORE_PHOTOS, { keyPath: 'id' })
          photos.createIndex('userId', 'userId', { unique: false })
        }
        if (!database.objectStoreNames.contains(STORE_OUTFITS)) {
          const outfits = database.createObjectStore(STORE_OUTFITS, { keyPath: 'id' })
          outfits.createIndex('userId', 'userId', { unique: false })
        }
        if (!database.objectStoreNames.contains(STORE_VISION_ANALYSES)) {
          const analyses = database.createObjectStore(STORE_VISION_ANALYSES, { keyPath: 'id' })
          analyses.createIndex('userId', 'userId', { unique: false })
        }
      }

      request.onsuccess = () => {
        const database = request.result
        database.onversionchange = () => {
          database.close()
          databasePromise = undefined
        }
        resolve(database)
      }

      request.onerror = () => {
        databasePromise = undefined
        reject(request.error || new Error('Could not open wardrobe storage.'))
      }

      request.onblocked = () => {
        databasePromise = undefined
        reject(new Error('Wardrobe storage is busy in another tab. Close other Closetly tabs and try again.'))
      }
    })
  }

  return databasePromise
}

function withTransaction(storeNames, mode, run) {
  return openDatabase().then((database) => new Promise((resolve, reject) => {
    let transaction
    try {
      transaction = database.transaction(storeNames, mode)
    } catch (error) {
      reject(error)
      return
    }

    let result
    let operationError
    transaction.oncomplete = () => resolve(typeof result === 'function' ? result() : result)
    transaction.onerror = () => reject(operationError || transaction.error || new Error('Wardrobe storage transaction failed.'))
    transaction.onabort = () => reject(operationError || transaction.error || new Error('Wardrobe storage transaction was cancelled.'))

    try {
      result = run(transaction, (error) => {
        operationError = error
        transaction.abort()
      })
    } catch (error) {
      operationError = error
      transaction.abort()
    }
  }))
}

export function loadWardrobe(userId) {
  return withTransaction([STORE_ITEMS, STORE_OUTFITS], 'readonly', (transaction) => {
    let items = []
    let outfits = []
    transaction.objectStore(STORE_ITEMS).index('userId').getAll(userId).onsuccess = (event) => {
      items = event.target.result
    }
    transaction.objectStore(STORE_OUTFITS).index('userId').getAll(userId).onsuccess = (event) => {
      outfits = event.target.result
    }
    return () => ({ items, outfits })
  })
}

export function loadPhotoRecords(userId, photoIds) {
  if (!photoIds.length) return Promise.resolve([])
  return withTransaction([STORE_PHOTOS], 'readonly', (transaction) => {
    const records = new Array(photoIds.length)
    const store = transaction.objectStore(STORE_PHOTOS)
    photoIds.forEach((id, index) => {
      const request = store.get(id)
      request.onsuccess = () => {
        if (request.result?.userId === userId) records[index] = request.result
      }
    })
    return () => records.filter(Boolean)
  })
}

export function loadCachedVisionAnalysis(userId, fingerprint) {
  const id = `${userId}:${fingerprint}`
  return withTransaction([STORE_VISION_ANALYSES], 'readonly', (transaction) => {
    let record
    transaction.objectStore(STORE_VISION_ANALYSES).get(id).onsuccess = (event) => {
      if (event.target.result?.userId === userId) record = event.target.result
    }
    return () => record || null
  })
}

export function saveCachedVisionAnalyses(userId, records) {
  if (!records.length) return Promise.resolve()
  return withTransaction([STORE_VISION_ANALYSES], 'readwrite', (transaction, abort) => {
    const store = transaction.objectStore(STORE_VISION_ANALYSES)
    records.forEach(({ fingerprint, analysis, model }) => {
      if (!fingerprint || !analysis || !model) {
        abort(new Error('A photo analysis could not be cached because required data is missing.'))
        return
      }
      store.put({
        id: `${userId}:${fingerprint}`,
        userId,
        fingerprint,
        analysis,
        model,
        createdAt: new Date().toISOString(),
      })
    })
  })
}

export function saveClothingItem(userId, item, photoRecords, removedPhotoIds = []) {
  return withTransaction([STORE_ITEMS, STORE_PHOTOS], 'readwrite', (transaction, abort) => {
    const photoStore = transaction.objectStore(STORE_PHOTOS)
    photoRecords.forEach((photo) => {
      if (photo.isNew) {
        const request = photoStore.get(photo.id)
        request.onsuccess = () => {
          if (request.result) {
            abort(new Error('A new photo could not be saved because its identifier already exists. Please try again.'))
            return
          }
          photoStore.add({
            id: photo.id,
            userId,
            blob: photo.blob,
            mimeType: photo.mimeType,
            fileName: photo.fileName,
            createdAt: photo.createdAt,
          })
        }
      } else {
        const request = photoStore.get(photo.id)
        request.onsuccess = () => {
          if (request.result?.userId !== userId) {
            abort(new Error('A photo could not be verified as part of this wardrobe. Please refresh and try again.'))
          }
        }
      }
    })

    removedPhotoIds.forEach((id) => {
      const request = photoStore.get(id)
      request.onsuccess = () => {
        if (request.result?.userId === userId) photoStore.delete(id)
        else abort(new Error('A photo could not be verified as part of this wardrobe. Please refresh and try again.'))
      }
    })

    const itemStore = transaction.objectStore(STORE_ITEMS)
    const itemRequest = itemStore.get(item.id)
    itemRequest.onsuccess = () => {
      if (itemRequest.result && itemRequest.result.userId !== userId) {
        abort(new Error('This clothing item belongs to a different browser profile. Refresh and try again.'))
        return
      }
      itemStore.put({
        ...item,
        userId,
        photoIds: photoRecords.map((photo) => photo.id),
        coverPhotoId: item.coverPhotoId,
      })
    }
  })
}

export function saveClothingItems(userId, entries, onProgress) {
  if (!entries.length) return Promise.reject(new Error('Select at least one clothing photo before saving.'))
  return withTransaction([STORE_ITEMS, STORE_PHOTOS], 'readwrite', (transaction, abort) => {
    const itemStore = transaction.objectStore(STORE_ITEMS)
    const photoStore = transaction.objectStore(STORE_PHOTOS)
    let completed = 0

    entries.forEach(({ item, photo }) => {
      if (!item.id || !photo?.id || !photo.blob) {
        abort(new Error('A clothing item or photo is missing required data. Please review the selection and try again.'))
        return
      }

      const itemRequest = itemStore.get(item.id)
      itemRequest.onsuccess = () => {
        if (itemRequest.result) {
          abort(new Error('A clothing item identifier already exists. Nothing was added; please try again.'))
          return
        }

        const photoRequest = photoStore.get(photo.id)
        photoRequest.onsuccess = () => {
          if (photoRequest.result) {
            abort(new Error('A photo identifier already exists. Nothing was added; please try again.'))
            return
          }

          photoStore.add({
            id: photo.id,
            userId,
            blob: photo.blob,
            mimeType: photo.mimeType,
            fileName: photo.fileName,
            createdAt: photo.createdAt,
          })
          itemStore.add({
            ...item,
            userId,
            photoIds: [photo.id],
            coverPhotoId: photo.id,
          })
          completed += 1
          onProgress?.(completed, entries.length)
        }
      }
    })
  })
}

export function removeClothingItem(userId, itemId) {
  return withTransaction([STORE_ITEMS, STORE_PHOTOS, STORE_OUTFITS], 'readwrite', (transaction, abort) => {
    const itemStore = transaction.objectStore(STORE_ITEMS)
    const itemRequest = itemStore.get(itemId)

    itemRequest.onsuccess = () => {
      const item = itemRequest.result
      if (!item || item.userId !== userId) {
        abort(new Error('This clothing item is no longer available in your wardrobe. Refresh and try again.'))
        return
      }

      itemStore.delete(itemId)
      const photoStore = transaction.objectStore(STORE_PHOTOS)
      item.photoIds.forEach((photoId) => {
        const photoRequest = photoStore.get(photoId)
        photoRequest.onsuccess = () => {
          if (photoRequest.result?.userId === userId) photoStore.delete(photoId)
        }
      })

      const outfitsStore = transaction.objectStore(STORE_OUTFITS)
      const outfitsRequest = outfitsStore.index('userId').getAll(userId)
      outfitsRequest.onsuccess = () => {
        outfitsRequest.result
          .filter((outfit) => outfit.itemIds.includes(itemId))
          .forEach((outfit) => {
            outfitsStore.delete(outfit.id)
            temporaryOutfitPieces(outfit).forEach(({ photoId }) => {
              if (!photoId) return
              const temporaryPhotoRequest = photoStore.get(photoId)
              temporaryPhotoRequest.onsuccess = () => {
                if (temporaryPhotoRequest.result?.userId === userId) photoStore.delete(photoId)
              }
            })
          })
      }
    }
  })
}

export function saveOutfit(userId, outfit, temporaryPhotos = []) {
  return withTransaction([STORE_OUTFITS, STORE_ITEMS, STORE_PHOTOS], 'readwrite', (transaction, abort) => {
    const itemStore = transaction.objectStore(STORE_ITEMS)
    const verifiedItemIds = new Set()
    const pieces = temporaryOutfitPieces(outfit)
    const photoRecords = Array.isArray(temporaryPhotos)
      ? temporaryPhotos
      : temporaryPhotos ? [temporaryPhotos] : []
    const photoByPieceId = new Map(photoRecords.map((photo) => [photo.id, photo]))
    const temporaryIds = new Set(pieces.map((piece) => piece.id))
    const wardrobeItemIds = outfit.itemIds.filter((id) => !temporaryIds.has(id))
    let remaining = wardrobeItemIds.length
    if (!outfit.itemIds.length) {
      abort(new Error('An outfit needs at least one clothing item.'))
      return
    }
    if (pieces.some((piece) => !photoByPieceId.get(piece.id)?.blob)) {
      abort(new Error('One or more uploaded outfit photos could not be saved. Upload them again and retry.'))
      return
    }

    const persistOutfit = () => {
      const savedItemIds = outfit.itemIds.filter((id) => verifiedItemIds.has(id) || temporaryIds.has(id))
      const record = { ...outfit, userId, itemIds: savedItemIds }
      delete record.temporaryPiece
      if (pieces.length) {
        record.temporaryPieces = pieces.map((piece) => {
          const photo = photoByPieceId.get(piece.id)
          const photoId = createId()
          transaction.objectStore(STORE_PHOTOS).add({
            id: photoId,
            userId,
            blob: photo.blob,
            mimeType: photo.mimeType,
            fileName: photo.fileName,
            createdAt: photo.createdAt || new Date().toISOString(),
          })
          return { ...piece, photoId }
        })
      } else {
        delete record.temporaryPieces
      }
      transaction.objectStore(STORE_OUTFITS).put(record)
    }

    if (!remaining) {
      persistOutfit()
      return
    }

    wardrobeItemIds.forEach((id) => {
      const request = itemStore.get(id)
      request.onsuccess = () => {
        if (request.result?.userId !== userId) {
          abort(new Error('One or more outfit pieces are no longer in your wardrobe. Refresh and try again.'))
          return
        }

        verifiedItemIds.add(id)
        remaining -= 1
        if (!remaining) persistOutfit()
      }
    })
  })
}

export function removeSavedOutfit(userId, outfitId) {
  return withTransaction([STORE_OUTFITS, STORE_PHOTOS], 'readwrite', (transaction, abort) => {
    const store = transaction.objectStore(STORE_OUTFITS)
    const request = store.get(outfitId)
    request.onsuccess = () => {
      if (request.result?.userId !== userId) {
        abort(new Error('This saved outfit is no longer available. Refresh and try again.'))
        return
      }
      store.delete(outfitId)
      const photoStore = transaction.objectStore(STORE_PHOTOS)
      temporaryOutfitPieces(request.result).forEach(({ photoId }) => {
        if (!photoId) return
        const photoRequest = photoStore.get(photoId)
        photoRequest.onsuccess = () => {
          if (photoRequest.result?.userId === userId) photoStore.delete(photoId)
        }
      })
    }
  })
}
