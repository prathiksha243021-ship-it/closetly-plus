import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import { SiteHeader } from '../components/SiteHeader.jsx'
import {
  getLocalProfileId,
  loadPhotoRecords,
  loadWardrobe,
  removeClothingItem,
  removeSavedOutfit,
  saveClothingItem,
  saveClothingItems,
  saveOutfit,
} from './storage.js'
import { assignStylistLabels } from './recommendations.js'
import { analyzePhotoEntries, completeLookFromVision, hasRequiredClothingMetadata, selectBestOutfitFromVision } from './vision.js'
import './wardrobe.css'

const CATEGORIES = ['Tops', 'Bottoms', 'Dresses', 'Outerwear', 'Shoes', 'Bags', 'Accessories']
const SUBCATEGORIES = {
  Tops: ['T-shirt', 'Shirt', 'Blouse', 'Knitwear', 'Tank top'],
  Bottoms: ['Jeans', 'Trousers', 'Skirt', 'Shorts'],
  Dresses: ['Mini dress', 'Midi dress', 'Maxi dress', 'Jumpsuit'],
  Outerwear: ['Coat', 'Jacket', 'Blazer', 'Cardigan'],
  Shoes: ['Sneakers', 'Heels', 'Boots', 'Flats', 'Sandals'],
  Bags: ['Tote', 'Shoulder bag', 'Crossbody', 'Clutch', 'Backpack'],
  Accessories: ['Jewellery', 'Belt', 'Scarf', 'Hat', 'Sunglasses'],
}
const COLOUR_OPTIONS = ['Black', 'White', 'Ivory', 'Cream', 'Beige', 'Brown', 'Tan', 'Taupe', 'Gray', 'Navy', 'Blue', 'Green', 'Red', 'Pink', 'Yellow', 'Purple', 'Multicolour', 'Other']
const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter', 'All Seasons']
const OCCASIONS = ['College', 'Office', 'Casual', 'Party', 'Wedding', 'Date Night', 'Travel', 'Other']
const PATTERNS = ['Solid', 'Stripe', 'Check', 'Floral', 'Print', 'Texture', 'Other']
const STYLES = ['Casual', 'Classic', 'Elegant', 'Minimalist', 'Sporty', 'Bohemian', 'Streetwear']
const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const ACCEPTED_EXTENSIONS = /\.(jpe?g|png|webp)$/i

function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function isSupportedImage(file) {
  return ACCEPTED_TYPES.has(file.type.toLowerCase()) || ACCEPTED_EXTENSIONS.test(file.name)
}

function photoSelectionKey(file) {
  return [file.name, file.size, file.lastModified, file.type].join('|')
}

function suggestCategoryFromFilename(fileName) {
  const name = fileName.toLowerCase().replace(/[-_]/g, ' ')
  const suggestions = [
    ['Dresses', /\b(dress(?:es)?|gowns?|jumpsuits?)\b/],
    ['Bottoms', /\b(jeans|trousers?|pants?|skirts?|shorts?)\b/],
    ['Shoes', /\b(shoes?|sneakers?|trainers?|heels?|boots?|sandals?|flats?)\b/],
    ['Bags', /\b(bags?|handbags?|totes?|clutches?|backpacks?)\b/],
    ['Outerwear', /\b(coats?|jackets?|blazers?|cardigans?)\b/],
    ['Accessories', /\b(accessor(?:y|ies)|belts?|scarves|hats?|jewell?ery|sunglasses)\b/],
    ['Tops', /\b(shirts?|tops?|blouses?|t-?shirts?|sweaters?|knitwear|sweatshirts?)\b/],
  ]
  return suggestions.find(([, pattern]) => pattern.test(name))?.[0] || ''
}

function suggestNameFromFilename(fileName) {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function findDuplicatePhotoItem(userId, items, blob) {
  if (!blob?.size) return null
  const itemByPhotoId = new Map(items.flatMap((item) => (item.photoIds || []).map((photoId) => [photoId, item])))
  if (!itemByPhotoId.size) return null

  const uploadedBytes = new Uint8Array(await blob.arrayBuffer())
  const photos = await loadPhotoRecords(userId, [...itemByPhotoId.keys()])
  for (const photo of photos) {
    if (!photo.blob || photo.blob.size !== blob.size) continue
    const existingBytes = new Uint8Array(await photo.blob.arrayBuffer())
    if (uploadedBytes.every((value, index) => value === existingBytes[index])) {
      return itemByPhotoId.get(photo.id) || null
    }
  }
  return null
}

function describeError(error) {
  if (error?.name === 'QuotaExceededError') {
    return 'Your browser storage is full. Remove large or unused photos, then try again.'
  }
  return error?.message || 'Something went wrong while saving your wardrobe. Please try again.'
}

function recognizedValue(value, fallback = '') {
  return value && value !== 'Unknown' ? value : fallback || ''
}

function styleAroundInputKey({ photos, selectedWardrobeIds, occasion, season, items, wardrobeAnalyses }) {
  return JSON.stringify({
    photos: photos.map((photo) => [photo.id, photo.analysis || null]),
    selectedWardrobeIds: [...selectedWardrobeIds].sort(),
    occasion,
    season,
    items: items.map((item) => [item.id, item.updatedAt, item.category, item.colour, item.pattern, item.style, item.season, item.occasion]),
    wardrobeAnalyses: Object.entries(wardrobeAnalyses).sort(([first], [second]) => first.localeCompare(second)),
  })
}

function withoutCoverUrl(item) {
  const metadata = { ...item }
  delete metadata.coverUrl
  delete metadata.blob
  delete metadata.isTemporary
  return metadata
}

function timeLabel(value) {
  if (!value) return ''
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))
}

function WardrobeIcon({ name, size = 20 }) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.55,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  }

  if (name === 'dress') return <svg {...props}><path d="M9 3h6l1 4 3 3-2 2-1.2-1V21H8.2V11L7 12l-2-2 3-3 1-4Z" /><path d="M9 3c0 1.7 1.2 2.5 3 2.5S15 4.7 15 3" /></svg>
  if (name === 'hanger') return <svg {...props}><path d="M12 5a2.5 2.5 0 0 0-2.5 2.5c0 .9.5 1.7 1.2 2.1V12L3 17.4A1 1 0 0 0 3.6 19h16.8a1 1 0 0 0 .6-1.6L13.3 12V9.6a2.5 2.5 0 0 0-1.3-4.6Z" /></svg>
  if (name === 'search') return <svg {...props}><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
  if (name === 'plus') return <svg {...props}><path d="M12 5v14M5 12h14" /></svg>
  if (name === 'heart') return <svg {...props}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" /></svg>
  if (name === 'camera') return <svg {...props}><path d="M4 7h3l1.5-2h7L17 7h3v12H4V7Z" /><circle cx="12" cy="13" r="3.5" /></svg>
  if (name === 'upload') return <svg {...props}><path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M4 14v6h16v-6" /></svg>
  if (name === 'close') return <svg {...props}><path d="m18 6-12 12M6 6l12 12" /></svg>
  if (name === 'arrow') return <svg {...props}><path d="M4 12h15M13 5l7 7-7 7" /></svg>
  if (name === 'chevron-left') return <svg {...props}><path d="m15 18-6-6 6-6" /></svg>
  if (name === 'chevron-right') return <svg {...props}><path d="m9 18 6-6-6-6" /></svg>
  if (name === 'trash') return <svg {...props}><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3" /></svg>
  if (name === 'calendar') return <svg {...props}><rect x="3" y="5" width="18" height="16" rx="1" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
  if (name === 'sparkle') return <svg {...props}><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" /></svg>
  return <svg {...props}><path d="M4 6h16v14H4zM8 3v6m8-6v6M4 11h16" /></svg>
}

function EmptyWardrobe({ onAdd }) {
  return (
    <section className="wardrobe-empty-state">
      <div className="empty-wardrobe-mark"><WardrobeIcon name="hanger" size={38} /></div>
      <p className="wardrobe-kicker">A fresh start</p>
      <h2>Your wardrobe is waiting!</h2>
      <p>Your personal style collection starts here. Add your first clothing item to get started.</p>
      <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={onAdd}>
        <WardrobeIcon name="plus" size={17} /> Add Your First Item
      </button>
      <span className="empty-state-note">Only your own photos. Always.</span>
    </section>
  )
}

function PhotoPreview({ photo, index, isCover, onCover, onRemove, onMove, readOnly = false }) {
  return (
    <article className={`photo-preview${isCover ? ' is-cover' : ''}`}>
      {photo.url && <img src={photo.url} alt={`Clothing photo ${index + 1}`} />}
      {isCover && <span className="cover-photo-label">Cover photo</span>}
      {!readOnly && (
        <div className="photo-preview-actions">
          {!isCover && <button type="button" onClick={onCover}>Make cover</button>}
          <div className="photo-order-actions">
            <button type="button" aria-label="Move photo earlier" disabled={index === 0} onClick={() => onMove(-1)}><WardrobeIcon name="chevron-left" size={15} /></button>
            <button type="button" aria-label="Move photo later" onClick={() => onMove(1)}><WardrobeIcon name="chevron-right" size={15} /></button>
            <button type="button" className="photo-remove" aria-label="Remove photo" onClick={onRemove}><WardrobeIcon name="close" size={15} /></button>
          </div>
        </div>
      )}
    </article>
  )
}

function BatchClothingPhoto({ photo, onFieldChange, onRemove }) {
  const subcategories = SUBCATEGORIES[photo.category] || []
  return (
    <article className="batch-clothing-photo">
      <div className="batch-clothing-photo-image">
        <img src={photo.url} alt={`Preview of ${photo.itemName || photo.fileName}`} />
        <button type="button" className="photo-remove" aria-label={`Remove ${photo.fileName}`} onClick={onRemove}>
          <WardrobeIcon name="close" size={15} />
        </button>
        <span>{photo.fileName}</span>
      </div>
      <div className="batch-clothing-photo-fields">
        <label className="form-field">
          Clothing name <span aria-hidden="true">*</span>
          <input value={photo.itemName} onChange={(event) => onFieldChange('itemName', event.target.value)} maxLength={90} required placeholder="e.g. Ivory linen shirt" />
        </label>
        <label className="form-field">
          Category <span aria-hidden="true">*</span>
          <select value={photo.category} onChange={(event) => { onFieldChange('category', event.target.value); onFieldChange('subcategory', '') }} required>
            <option value="">Choose category</option>
            {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
          </select>
        </label>
        <label className="form-field">
          Subcategory
          <select value={photo.subcategory} onChange={(event) => onFieldChange('subcategory', event.target.value)} disabled={!photo.category}>
            <option value="">Choose subcategory</option>
            {subcategories.map((subcategory) => <option key={subcategory}>{subcategory}</option>)}
          </select>
        </label>
        <label className="form-field">
          Colour <span aria-hidden="true">*</span>
          <input list={`batch-colours-${photo.id}`} value={photo.colour} onChange={(event) => onFieldChange('colour', event.target.value)} maxLength={40} required placeholder="e.g. Warm beige" />
          <datalist id={`batch-colours-${photo.id}`}>{COLOUR_OPTIONS.map((colour) => <option key={colour} value={colour} />)}</datalist>
        </label>
        <label className="form-field">
          Brand <span className="field-optional">(optional)</span>
          <input value={photo.brand} onChange={(event) => onFieldChange('brand', event.target.value)} maxLength={70} placeholder="Brand name" />
        </label>
        <label className="form-field">
          Size <span className="field-optional">(optional)</span>
          <input value={photo.size} onChange={(event) => onFieldChange('size', event.target.value)} maxLength={30} placeholder="e.g. M, 8, 39" />
        </label>
        <label className="form-field">
          Season
          <select value={photo.season} onChange={(event) => onFieldChange('season', event.target.value)}>
            <option value="">Choose season</option>
            {SEASONS.map((season) => <option key={season}>{season}</option>)}
          </select>
        </label>
        <label className="form-field">
          Occasion
          <select value={photo.occasion} onChange={(event) => onFieldChange('occasion', event.target.value)}>
            <option value="">Choose occasion</option>
            {OCCASIONS.map((occasion) => <option key={occasion}>{occasion}</option>)}
          </select>
        </label>
        <label className="form-field">
          Pattern / print
          <select value={photo.pattern} onChange={(event) => onFieldChange('pattern', event.target.value)}>
            <option value="">Not specified</option>
            {PATTERNS.map((pattern) => <option key={pattern}>{pattern}</option>)}
          </select>
        </label>
        <label className="form-field">
          Style <span className="field-optional">(optional)</span>
          <input list={`batch-styles-${photo.id}`} value={photo.style} onChange={(event) => onFieldChange('style', event.target.value)} maxLength={40} placeholder="e.g. Minimalist" />
          <datalist id={`batch-styles-${photo.id}`}>{STYLES.map((style) => <option key={style} value={style} />)}</datalist>
        </label>
        <label className="form-field batch-description-field">
          Description <span className="field-optional">(optional)</span>
          <textarea value={photo.description} onChange={(event) => onFieldChange('description', event.target.value)} maxLength={500} rows={2} placeholder="Fabric, fit or styling notes" />
        </label>
      </div>
    </article>
  )
}

function ClothingEditor({ userId, item, onClose, onSave, onSaveBatch }) {
  const [fields, setFields] = useState(() => ({
    name: item?.name || '',
    category: item?.category || '',
    subcategory: item?.subcategory || '',
    brand: item?.brand || '',
    colour: item?.colour || '',
    size: item?.size || '',
    season: item?.season || '',
    occasion: item?.occasion || '',
    pattern: item?.pattern || '',
    style: item?.style || '',
    description: item?.description || '',
  }))
  const [photos, setPhotos] = useState([])
  const [removedPhotoIds, setRemovedPhotoIds] = useState([])
  const [coverPhotoId, setCoverPhotoId] = useState(item?.coverPhotoId || '')
  const [loadingPhotos, setLoadingPhotos] = useState(Boolean(item))
  const [saving, setSaving] = useState(false)
  const [separateItems, setSeparateItems] = useState(!item)
  const [batchSaveProgress, setBatchSaveProgress] = useState({ completed: 0, total: 0 })
  const [cameraActive, setCameraActive] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const previewUrlsRef = useRef(new Set())
  const batchMode = !item && separateItems && photos.length > 1

  const rememberPreview = (blob) => {
    const url = URL.createObjectURL(blob)
    previewUrlsRef.current.add(url)
    return url
  }

  const releasePreview = (url) => {
    if (previewUrlsRef.current.delete(url)) URL.revokeObjectURL(url)
  }

  useEffect(() => {
    let active = true
    const previewUrls = previewUrlsRef.current
    async function readExistingPhotos() {
      if (!item) {
        setLoadingPhotos(false)
        return
      }
      try {
        const records = await loadPhotoRecords(userId, item.photoIds || [])
        if (!active) return
        const previews = records.map((record) => ({
          id: record.id,
          blob: record.blob,
          mimeType: record.mimeType,
          fileName: record.fileName,
          isNew: false,
          url: rememberPreview(record.blob),
        }))
        setPhotos(previews)
        if (!previews.some((photo) => photo.id === item.coverPhotoId)) {
          setCoverPhotoId(previews[0]?.id || '')
        }
      } catch (loadError) {
        if (active) setError(describeError(loadError))
      } finally {
        if (active) setLoadingPhotos(false)
      }
    }

    readExistingPhotos()
    return () => {
      active = false
      streamRef.current?.getTracks().forEach((track) => track.stop())
      previewUrls.forEach((url) => URL.revokeObjectURL(url))
      previewUrls.clear()
    }
  }, [item, userId])

  useEffect(() => {
    if (!cameraActive) return undefined
    let active = true
    let stream

    if (!navigator.mediaDevices?.getUserMedia) {
      Promise.resolve().then(() => {
        if (active) setError('Camera access is not available in this browser. You can still add photos from your gallery.')
      })
      return () => { active = false }
    }

    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((cameraStream) => {
        stream = cameraStream
        if (!active) {
          cameraStream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = cameraStream
        if (videoRef.current) videoRef.current.srcObject = cameraStream
        setError('')
      })
      .catch((cameraError) => {
        if (!active) return
        setCameraActive(false)
        if (cameraError.name === 'NotAllowedError' || cameraError.name === 'PermissionDeniedError') {
          setError('Camera permission was denied. Allow camera access in your browser settings, or choose photos from your gallery.')
        } else if (cameraError.name === 'NotFoundError' || cameraError.name === 'DevicesNotFoundError') {
          setError('No camera was found on this device. You can still choose photos from your gallery.')
        } else {
          setError(`Could not open the camera: ${cameraError.message || 'please try again or choose photos from your gallery.'}`)
        }
      })

    return () => {
      active = false
      stream?.getTracks().forEach((track) => track.stop())
      if (streamRef.current === stream) streamRef.current = null
    }
  }, [cameraActive])

  const addFiles = (fileList) => {
    const files = Array.from(fileList)
    const accepted = files.filter(isSupportedImage)
    const rejectedCount = files.length - accepted.length
    if (rejectedCount) setError(`${rejectedCount} file${rejectedCount === 1 ? '' : 's'} skipped. Choose JPG, JPEG, PNG, or WEBP photos.`)
    else setError('')

    const nextPhotos = accepted.map((file) => ({
      id: createId(),
      blob: file,
      fileName: file.name,
      mimeType: file.type || 'image/jpeg',
      isNew: true,
      createdAt: new Date().toISOString(),
      url: rememberPreview(file),
      itemName: suggestNameFromFilename(file.name),
      category: suggestCategoryFromFilename(file.name),
      subcategory: '',
      brand: '',
      colour: '',
      size: '',
      season: '',
      occasion: '',
      pattern: '',
      style: '',
      description: '',
    }))
    if (nextPhotos.length) setPhotos((current) => [...current, ...nextPhotos])
  }

  const toggleCamera = () => {
    if (cameraActive) {
      setCameraActive(false)
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is not available in this browser. You can still add photos from your gallery.')
      return
    }
    setError('')
    setCameraActive(true)
  }

  const capturePhoto = () => {
    const video = videoRef.current
    if (!video?.videoWidth || !video.videoHeight) {
      setError('The camera is still starting. Please try again in a moment.')
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    canvas.toBlob((blob) => {
      if (!blob) {
        setError('Could not capture that photo. Please try again.')
        return
      }
      const file = new File([blob], `closetly-${Date.now()}.jpg`, { type: 'image/jpeg' })
      addFiles([file])
      setCameraActive(false)
    }, 'image/jpeg', 0.94)
  }

  const removePhoto = (photo) => {
    setPhotos((current) => current.filter((entry) => entry.id !== photo.id))
    releasePreview(photo.url)
    if (!photo.isNew) setRemovedPhotoIds((current) => [...current, photo.id])
    if (coverPhotoId === photo.id) {
      setCoverPhotoId(photos.find((entry) => entry.id !== photo.id)?.id || '')
    }
  }

  const movePhoto = (index, direction) => {
    const nextIndex = index + direction
    if (nextIndex < 0 || nextIndex >= photos.length) return
    const reordered = [...photos]
    ;[reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]]
    setPhotos(reordered)
  }

  const updateField = (field, value) => {
    setFields((current) => ({ ...current, [field]: value }))
  }

  const updatePhotoField = (photoId, field, value) => {
    setPhotos((current) => current.map((photo) => (
      photo.id === photoId ? { ...photo, [field]: value } : photo
    )))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!photos.length) {
      setError('Add at least one photo of this clothing item before saving.')
      return
    }
    if (batchMode) {
      const invalidIndex = photos.findIndex((photo) => !photo.itemName.trim() || !photo.category || !photo.colour.trim())
      if (invalidIndex !== -1) {
        setError(`Complete the clothing name, category, and colour for photo ${invalidIndex + 1} before saving.`)
        return
      }

      setError('')
      setSaving(true)
      setBatchSaveProgress({ completed: 0, total: photos.length })
      const now = new Date().toISOString()
      const entries = photos.map((photo) => ({
        item: {
          id: createId(),
          name: photo.itemName.trim(),
          category: photo.category,
          subcategory: photo.subcategory,
          brand: photo.brand,
          colour: photo.colour.trim(),
          size: photo.size,
          season: photo.season,
          occasion: photo.occasion,
          pattern: photo.pattern,
          style: photo.style,
          description: photo.description,
          isFavourite: false,
          createdAt: now,
          updatedAt: now,
          coverPhotoId: photo.id,
        },
        photo: {
          id: photo.id,
          blob: photo.blob,
          mimeType: photo.mimeType,
          fileName: photo.fileName,
          createdAt: photo.createdAt || now,
        },
      }))
      try {
        await onSaveBatch(entries, (completed, total) => setBatchSaveProgress({ completed, total }))
      } catch (saveError) {
        setError(describeError(saveError))
        setSaving(false)
      }
      return
    }

    setError('')
    setSaving(true)
    const now = new Date().toISOString()
    try {
      await onSave({
        ...item,
        ...fields,
        id: item?.id || createId(),
        isFavourite: item?.isFavourite || false,
        createdAt: item?.createdAt || now,
        updatedAt: now,
        photoIds: photos.map((photo) => photo.id),
        coverPhotoId: photos.some((photo) => photo.id === coverPhotoId) ? coverPhotoId : photos[0].id,
      }, photos.map(({ id, blob, mimeType, fileName, createdAt, isNew }) => ({
        id, blob, mimeType, fileName, createdAt: createdAt || now, isNew,
      })), removedPhotoIds)
    } catch (saveError) {
      setError(describeError(saveError))
      setSaving(false)
    }
  }

  const handleClose = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setCameraActive(false)
    onClose()
  }

  return (
    <div className="wardrobe-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) handleClose() }}>
      <section className="wardrobe-modal item-editor-modal" role="dialog" aria-modal="true" aria-labelledby="item-editor-heading">
        <div className="wardrobe-modal-heading">
          <div>
            <p className="wardrobe-kicker">{item ? 'Make it yours' : 'Add to your wardrobe'}</p>
            <h2 id="item-editor-heading">{item ? 'Edit clothing item' : 'Add a clothing item'}</h2>
          </div>
          <button type="button" className="wardrobe-icon-button" aria-label="Close item form" onClick={handleClose} disabled={saving}><WardrobeIcon name="close" /></button>
        </div>

        <form className="item-editor-form" onSubmit={handleSubmit}>
          <section className="editor-photo-section">
            <div className="form-section-heading">
              <div><h3>Your photos</h3><p>Select multiple photos at once, then add more photos or camera captures before saving.</p></div>
            </div>
            <div className="photo-source-actions">
              <button type="button" className="wardrobe-button wardrobe-button-outline" onClick={toggleCamera}>
                <WardrobeIcon name="camera" size={17} /> {cameraActive ? 'Close Camera' : 'Take a Photo'}
              </button>
              <button type="button" className="wardrobe-button wardrobe-button-outline" onClick={() => fileInputRef.current?.click()}>
                <WardrobeIcon name="upload" size={17} /> Upload from Gallery
              </button>
              <input
                ref={fileInputRef}
                className="visually-hidden"
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                onChange={(event) => { addFiles(event.currentTarget.files); event.currentTarget.value = '' }}
              />
            </div>
            {!item && photos.length > 1 && (
              <label className="batch-mode-toggle">
                <input type="checkbox" checked={separateItems} onChange={(event) => setSeparateItems(event.target.checked)} />
                <span>Save each selected photo as its own clothing item</span>
                <small>Turn this off to save multiple angles as photos of one item.</small>
              </label>
            )}
            {cameraActive && (
              <div className="camera-panel">
                <video ref={videoRef} autoPlay muted playsInline aria-label="Live camera preview" />
                <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={capturePhoto}><WardrobeIcon name="camera" size={17} /> Capture Photo</button>
              </div>
            )}
            {loadingPhotos ? <p className="inline-loading">Loading your existing photos…</p> : null}
            {photos.length > 0 && (
              <div className={batchMode ? 'batch-clothing-photo-list' : 'photo-preview-grid'}>
                {batchMode
                  ? photos.map((photo) => (
                    <BatchClothingPhoto
                      key={photo.id}
                      photo={photo}
                      onFieldChange={(field, value) => updatePhotoField(photo.id, field, value)}
                      onRemove={() => removePhoto(photo)}
                    />
                  ))
                  : photos.map((photo, index) => (
                    <PhotoPreview
                      key={photo.id}
                      photo={photo}
                      index={index}
                      isCover={photo.id === coverPhotoId || (!coverPhotoId && index === 0)}
                      onCover={() => setCoverPhotoId(photo.id)}
                      onRemove={() => removePhoto(photo)}
                      onMove={(direction) => movePhoto(index, direction)}
                    />
                  ))}
              </div>
            )}
            {!photos.length && !loadingPhotos && <p className="photo-empty-note">Your uploaded photos will appear here before you save.</p>}
          </section>

          {!batchMode && <div className="editor-fields-grid">
            <label className="form-field form-field-wide">
              Clothing name <span aria-hidden="true">*</span>
              <input value={fields.name} onChange={(event) => updateField('name', event.target.value)} maxLength={90} required placeholder="e.g. Ivory linen shirt" />
            </label>
            <label className="form-field">
              Category <span aria-hidden="true">*</span>
              <select value={fields.category} onChange={(event) => { updateField('category', event.target.value); updateField('subcategory', '') }} required>
                <option value="">Choose category</option>
                {CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label className="form-field">
              Subcategory
              <select value={fields.subcategory} onChange={(event) => updateField('subcategory', event.target.value)} disabled={!fields.category}>
                <option value="">Choose subcategory</option>
                {(SUBCATEGORIES[fields.category] || []).map((subcategory) => <option key={subcategory} value={subcategory}>{subcategory}</option>)}
              </select>
            </label>
            <label className="form-field">
              Colour <span aria-hidden="true">*</span>
              <input list="wardrobe-colour-options" value={fields.colour} onChange={(event) => updateField('colour', event.target.value)} maxLength={40} required placeholder="e.g. Warm beige" />
              <datalist id="wardrobe-colour-options">{COLOUR_OPTIONS.map((colour) => <option key={colour} value={colour} />)}</datalist>
            </label>
            <label className="form-field">
              Brand <span className="field-optional">(optional)</span>
              <input value={fields.brand} onChange={(event) => updateField('brand', event.target.value)} maxLength={70} placeholder="Brand name" />
            </label>
            <label className="form-field">
              Size <span className="field-optional">(optional)</span>
              <input value={fields.size} onChange={(event) => updateField('size', event.target.value)} maxLength={30} placeholder="e.g. M, 8, 39" />
            </label>
            <label className="form-field">
              Season
              <select value={fields.season} onChange={(event) => updateField('season', event.target.value)}>
                <option value="">Choose season</option>
                {SEASONS.map((season) => <option key={season} value={season}>{season}</option>)}
              </select>
            </label>
            <label className="form-field">
              Occasion
              <select value={fields.occasion} onChange={(event) => updateField('occasion', event.target.value)}>
                <option value="">Choose occasion</option>
                {OCCASIONS.map((occasion) => <option key={occasion} value={occasion}>{occasion}</option>)}
              </select>
            </label>
            <label className="form-field">
              Pattern / print
              <select value={fields.pattern} onChange={(event) => updateField('pattern', event.target.value)}>
                <option value="">Not specified</option>
                {PATTERNS.map((pattern) => <option key={pattern} value={pattern}>{pattern}</option>)}
              </select>
            </label>
            <label className="form-field">
              Style <span className="field-optional">(optional)</span>
              <input list="wardrobe-style-options" value={fields.style} onChange={(event) => updateField('style', event.target.value)} maxLength={40} placeholder="e.g. Minimalist" />
              <datalist id="wardrobe-style-options">{STYLES.map((style) => <option key={style} value={style} />)}</datalist>
            </label>
            <label className="form-field form-field-wide">
              Description <span className="field-optional">(optional)</span>
              <textarea value={fields.description} onChange={(event) => updateField('description', event.target.value)} maxLength={500} rows={3} placeholder="Notes about fabric, fit or how you like to wear it" />
            </label>
          </div>}

          {error && <p className="wardrobe-alert" role="alert">{error}</p>}
          {saving && batchMode && (
            <p className="batch-upload-progress" role="status" aria-live="polite">
              Saving {batchSaveProgress.completed} of {batchSaveProgress.total} clothing items and photos…
            </p>
          )}
          <div className="editor-form-actions">
            <button type="button" className="wardrobe-button wardrobe-button-text" onClick={handleClose} disabled={saving}>Cancel</button>
            <button type="submit" className="wardrobe-button wardrobe-button-dark" disabled={saving || loadingPhotos}>
              {saving ? (batchMode ? `Saving ${batchSaveProgress.completed} of ${batchSaveProgress.total}…` : 'Saving…') : batchMode ? `Add ${photos.length} Clothes to My Wardrobe` : item ? 'Save Changes' : 'Add to My Wardrobe'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function ItemDetails({ userId, item, onClose, onEdit }) {
  const [photos, setPhotos] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    let urls = []
    async function readPhotos() {
      try {
        const records = await loadPhotoRecords(userId, item.photoIds || [])
        if (!active) return
        const previews = records.map((record) => {
          const url = URL.createObjectURL(record.blob)
          urls.push(url)
          return { ...record, url }
        })
        setPhotos(previews)
      } catch (loadError) {
        if (active) setError(describeError(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }
    readPhotos()
    return () => {
      active = false
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [item, userId])

  return (
    <div className="wardrobe-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="wardrobe-modal item-details-modal" role="dialog" aria-modal="true" aria-labelledby="item-details-heading">
        <div className="wardrobe-modal-heading">
          <div><p className="wardrobe-kicker">{item.category}{item.subcategory ? ` · ${item.subcategory}` : ''}</p><h2 id="item-details-heading">{item.name}</h2></div>
          <button type="button" className="wardrobe-icon-button" aria-label="Close clothing details" onClick={onClose}><WardrobeIcon name="close" /></button>
        </div>
        {loading && <p className="inline-loading">Loading your photos…</p>}
        {error && <p className="wardrobe-alert" role="alert">{error}</p>}
        {!loading && photos.length > 0 && (
          <div className="details-photo-grid">
            {photos.map((photo) => <img key={photo.id} src={photo.url} alt={`${item.name} clothing photo`} />)}
          </div>
        )}
        <dl className="item-detail-list">
          {[
            ['Brand', item.brand],
            ['Colour', item.colour],
            ['Size', item.size],
            ['Season', item.season],
            ['Occasion', item.occasion],
            ['Pattern', item.pattern],
            ['Added', timeLabel(item.createdAt)],
            ['Description', item.description],
          ].filter(([, value]) => value).map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        <div className="editor-form-actions">
          <button type="button" className="wardrobe-button wardrobe-button-text" onClick={onClose}>Close</button>
          <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={() => onEdit(item)}>Edit Item</button>
        </div>
      </section>
    </div>
  )
}

function ClothingCard({ item, onFavourite, onDetails, onEdit, onDelete, busy }) {
  return (
    <article className="clothing-card">
      <div className="clothing-card-image">
        {item.coverUrl
          ? <img src={item.coverUrl} alt={item.name} loading="lazy" />
          : <div className="missing-cover"><WardrobeIcon name="dress" size={32} /><span>Photo unavailable</span></div>}
        <button
          type="button"
          className={`item-favourite-button${item.isFavourite ? ' is-favourite' : ''}`}
          aria-label={item.isFavourite ? `Remove ${item.name} from favourites` : `Add ${item.name} to favourites`}
          aria-pressed={item.isFavourite}
          disabled={busy}
          onClick={() => onFavourite(item)}
        >
          <WardrobeIcon name="heart" size={18} />
        </button>
        {item.photoIds.length > 1 && <span className="photo-count-badge">{item.photoIds.length} photos</span>}
      </div>
      <div className="clothing-card-details">
        <div className="clothing-card-title-line">
          <div><h3>{item.name}</h3><p>{item.brand || item.subcategory || item.category}</p></div>
          <span className="clothing-category-tag">{item.category}</span>
        </div>
        <div className="clothing-card-meta"><span>{item.colour}</span><span>{timeLabel(item.createdAt)}</span></div>
        <div className="clothing-card-actions">
          <button type="button" onClick={() => onDetails(item)}>View Details</button>
          <button type="button" onClick={() => onEdit(item)}>Edit</button>
          <button type="button" aria-label={`Delete ${item.name}`} onClick={() => onDelete(item)}><WardrobeIcon name="trash" size={15} /></button>
        </div>
      </div>
    </article>
  )
}

function OutfitPieces({ items, compact = false }) {
  return (
    <div className={`outfit-pieces${compact ? ' is-compact' : ''}`}>
      {items.map((item) => (
        <div className="outfit-piece" key={item.id}>
          {item.coverUrl
            ? <img src={item.coverUrl} alt={item.stylistLabel || item.name} loading="lazy" />
            : <div className="missing-cover"><WardrobeIcon name="dress" size={22} /></div>}
          <span>{item.stylistLabel || item.name}</span>
        </div>
      ))}
    </div>
  )
}

function StyleAroundItem({ profileId, items, savedOutfits, occasion, season, onOccasionChange, onSeasonChange, onAddToWardrobe, onSave, onWear, onDetails, onNavigate }) {
  const { addToCart } = useAuth()
  const [photos, setPhotos] = useState([])
  const [selectedPhotoId, setSelectedPhotoId] = useState('')
  const [selectedWardrobeIds, setSelectedWardrobeIds] = useState([])
  const [wardrobeAnalyses, setWardrobeAnalyses] = useState({})
  const [allowDuplicatePhotos, setAllowDuplicatePhotos] = useState(false)
  const [savingToWardrobe, setSavingToWardrobe] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisPhase, setAnalysisPhase] = useState('')
  const [analysisProgress, setAnalysisProgress] = useState({ completed: 0, total: 0, inFlightTarget: 0, cachedCount: 0 })
  const [cameraActive, setCameraActive] = useState(false)
  const [error, setError] = useState('')
  const [bestOutfitState, setBestOutfitState] = useState({ key: '', outfit: null })
  const [hasAnalyzedOnce, setHasAnalyzedOnce] = useState(false)
  const [completeLookSizes, setCompleteLookSizes] = useState({})
  const [addingLookProductId, setAddingLookProductId] = useState('')
  const [lookCartNotice, setLookCartNotice] = useState('')
  const [lookCartError, setLookCartError] = useState('')
  const [visionConsent, setVisionConsent] = useState(() => {
    try {
      return localStorage.getItem('closetly-plus:gemini-vision-consent-v1') === 'accepted'
    } catch {
      return false
    }
  })
  const [showConsentPrompt, setShowConsentPrompt] = useState(false)
  const [consentChecked, setConsentChecked] = useState(false)
  const galleryInputRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const photosRef = useRef([])
  const previewUrlsRef = useRef(new Set())
  const nextUploadNumberRef = useRef(1)
  const requestVersionRef = useRef(0)
  const selectionCacheRef = useRef(new Map())

  const updatePhotos = (updater) => {
    const nextPhotos = typeof updater === 'function' ? updater(photosRef.current) : updater
    photosRef.current = nextPhotos
    setPhotos(nextPhotos)
  }

  useEffect(() => () => {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    previewUrlsRef.current.clear()
  }, [])

  useEffect(() => {
    if (!cameraActive) return undefined
    let active = true
    let stream
    if (!navigator.mediaDevices?.getUserMedia) {
      Promise.resolve().then(() => {
        if (active) setError('Camera access is not available in this browser. You can still upload a photo from your gallery.')
      })
      return () => { active = false }
    }

    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((cameraStream) => {
        stream = cameraStream
        if (!active) {
          cameraStream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = cameraStream
        if (videoRef.current) videoRef.current.srcObject = cameraStream
        setError('')
      })
      .catch((cameraError) => {
        if (!active) return
        setCameraActive(false)
        if (cameraError.name === 'NotAllowedError' || cameraError.name === 'PermissionDeniedError') {
          setError('Camera permission was denied. Allow camera access in browser settings or upload a photo from your gallery.')
        } else if (cameraError.name === 'NotFoundError' || cameraError.name === 'DevicesNotFoundError') {
          setError('No camera was found on this device. You can still upload a photo from your gallery.')
        } else {
          setError(`Could not open the camera: ${cameraError.message || 'please try again or upload a photo from your gallery.'}`)
        }
      })

    return () => {
      active = false
      stream?.getTracks().forEach((track) => track.stop())
      if (streamRef.current === stream) streamRef.current = null
    }
  }, [cameraActive])

  const handleFiles = (files) => {
    const acceptedFiles = []
    let unsupportedCount = 0
    files.forEach((file) => {
      if (isSupportedImage(file)) acceptedFiles.push(file)
      else unsupportedCount += 1
    })

    const seenKeys = new Set(photosRef.current.map((photo) => photo.selectionKey))
    const nextPhotos = []
    let duplicateCount = 0
    acceptedFiles.forEach((file) => {
      const selectionKey = photoSelectionKey(file)
      if (!allowDuplicatePhotos && seenKeys.has(selectionKey)) {
        duplicateCount += 1
        return
      }
      seenKeys.add(selectionKey)
      const url = URL.createObjectURL(file)
      previewUrlsRef.current.add(url)
      const uploadNumber = nextUploadNumberRef.current
      nextUploadNumberRef.current += 1
      nextPhotos.push({
        id: createId(),
        uploadNumber,
        selectionKey,
        blob: file,
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
        createdAt: new Date().toISOString(),
        url,
        savedItem: null,
      })
    })

    if (nextPhotos.length) {
      const updatedPhotos = [...photosRef.current, ...nextPhotos]
      updatePhotos(updatedPhotos)
      setSelectedPhotoId((current) => current || nextPhotos[0].id)
      setBestOutfitState({ key: '', outfit: null })
      if (hasAnalyzedOnce && visionConsent) {
        setError('')
        void generateMatches(updatedPhotos)
        return
      }
    }

    if (unsupportedCount) {
      setError(`${unsupportedCount} unsupported photo${unsupportedCount === 1 ? ' was' : 's were'} skipped. Choose JPG, JPEG, PNG, or WEBP images.`)
    } else if (duplicateCount) {
      setError(`${duplicateCount} duplicate photo${duplicateCount === 1 ? ' was' : 's were'} skipped. Enable “Allow intentional duplicates” to add another copy.`)
    } else {
      setError('')
    }
  }

  const labeledPhotos = useMemo(() => assignStylistLabels(photos), [photos])
  const selectedPhoto = labeledPhotos.find((photo) => photo.id === selectedPhotoId) || null
  const category = selectedPhoto?.analysis?.category
  const analysisPending = analyzing
  const topCount = labeledPhotos.filter((photo) => photo.analysis?.category === 'Tops').length
  const pantCount = labeledPhotos.filter((photo) => photo.analysis?.category === 'Bottoms').length

  const removePhoto = (photoId) => {
    const removedPhoto = photosRef.current.find((photo) => photo.id === photoId)
    if (removedPhoto?.url) {
      URL.revokeObjectURL(removedPhoto.url)
      previewUrlsRef.current.delete(removedPhoto.url)
    }
    const nextPhotos = photosRef.current.filter((photo) => photo.id !== photoId)
    updatePhotos(nextPhotos)
    if (selectedPhotoId === photoId) setSelectedPhotoId(nextPhotos[0]?.id || '')
    setBestOutfitState({ key: '', outfit: null })
    setError('')

    if (hasAnalyzedOnce && visionConsent && nextPhotos.length >= 2) {
      const remainingTops = nextPhotos.filter((photo) => (photo.analysis?.category || photo.savedItem?.category) === 'Tops')
      const remainingPants = nextPhotos.filter((photo) => (photo.analysis?.category || photo.savedItem?.category) === 'Bottoms')
      const hasUnanalyzed = nextPhotos.some((photo) => !photo.analysis)
      if (hasUnanalyzed || (remainingTops.length >= 1 && remainingPants.length >= 1)) {
        void generateMatches(nextPhotos)
      }
    }
  }

  const toggleWardrobeItemForMatching = (itemId) => {
    setSelectedWardrobeIds((current) => (
      current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId]
    ))
    setBestOutfitState({ key: '', outfit: null })
  }

  const captureCameraPhoto = () => {
    const video = videoRef.current
    if (!video?.videoWidth || !video.videoHeight) {
      setError('The camera is still starting. Please try again in a moment.')
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const context = canvas.getContext('2d')
    if (!context) {
      setError('Could not capture that photo. Please upload a photo from your gallery instead.')
      return
    }
    context.drawImage(video, 0, 0)
    canvas.toBlob((blob) => {
      if (!blob) {
        setError('Could not capture that photo. Please try again.')
        return
      }
      handleFiles([new File([blob], `closetly-style-${Date.now()}.jpg`, { type: 'image/jpeg' })])
      setCameraActive(false)
    }, 'image/jpeg', 0.94)
  }

  const buildUploadedItems = useCallback((photoList) => assignStylistLabels(photoList).map((photo) => {
    const analysis = photo.analysis || {}
    return {
      ...(photo.savedItem || {}),
      id: photo.savedItem?.id || photo.id,
      uploadNumber: photo.uploadNumber,
      stylistLabel: photo.stylistLabel,
      name: photo.savedItem?.name || recognizedValue(analysis.name) || photo.stylistLabel,
      category: recognizedValue(analysis.category, photo.savedItem?.category) || 'Unknown',
      colour: recognizedValue(analysis.colour, photo.savedItem?.colour),
      pattern: recognizedValue(analysis.pattern, photo.savedItem?.pattern),
      design: recognizedValue(analysis.design, photo.savedItem?.design),
      style: recognizedValue(analysis.style, photo.savedItem?.style),
      season: recognizedValue(analysis.season, photo.savedItem?.season),
      occasion: recognizedValue(analysis.occasion, photo.savedItem?.occasion),
      visualDescription: recognizedValue(analysis.visualDescription),
      photoIds: photo.savedItem?.photoIds || [],
      coverPhotoId: photo.savedItem?.coverPhotoId || '',
      coverUrl: photo.url,
      blob: photo.blob,
      fileName: photo.fileName,
      mimeType: photo.mimeType,
      createdAt: photo.savedItem?.createdAt || photo.createdAt,
      isTemporary: !photo.savedItem,
    }
  }), [])

  const uploadedItems = useMemo(() => buildUploadedItems(photos), [buildUploadedItems, photos])
  const validSelectedWardrobeIds = useMemo(
    () => selectedWardrobeIds.filter((id) => items.some((item) => item.id === id)),
    [items, selectedWardrobeIds],
  )
  const focusedItemIds = useMemo(() => [
    ...uploadedItems.map((item) => item.id),
    ...validSelectedWardrobeIds,
  ], [uploadedItems, validSelectedWardrobeIds])
  const inputKey = useMemo(() => styleAroundInputKey({
    photos,
    selectedWardrobeIds,
    occasion,
    season,
    items,
    wardrobeAnalyses,
  }), [photos, selectedWardrobeIds, occasion, season, items, wardrobeAnalyses])
  const bestOutfit = bestOutfitState.key === inputKey ? bestOutfitState.outfit : null
  const hasGenerated = Boolean(focusedItemIds.length && bestOutfitState.key === inputKey && bestOutfit)

  const generateMatches = async (overridePhotos = null) => {
    const targetPhotos = Array.isArray(overridePhotos) ? overridePhotos : photosRef.current
    const requestVersion = requestVersionRef.current + 1
    requestVersionRef.current = requestVersion

    setAnalyzing(true)
    setAnalysisPhase('analyzing')
    setError('')
    setBestOutfitState({ key: '', outfit: null })

    try {
      const photosToAnalyze = targetPhotos.filter((photo) => !photo.analysis)
      const temporaryEntries = photosToAnalyze.map((photo) => ({
        id: `stylist:${photo.id}`,
        blob: photo.blob,
        fileName: photo.fileName,
      }))

      let nextPhotos = targetPhotos
      if (temporaryEntries.length) {
        setAnalysisProgress({
          completed: 0,
          total: temporaryEntries.length,
          inFlightTarget: Math.min(1, temporaryEntries.length),
          cachedCount: 0,
        })
        const tempAnalysisMap = await analyzePhotoEntries(
          profileId,
          temporaryEntries,
          (completed, total, meta = {}) => {
            if (requestVersionRef.current === requestVersion) {
              setAnalysisProgress({
                completed,
                total,
                inFlightTarget: meta.inFlightTarget || completed,
                cachedCount: meta.cachedCount || 0,
              })
            }
          },
        )
        if (requestVersionRef.current !== requestVersion) return
        nextPhotos = targetPhotos.map((photo) => ({
          ...photo,
          analysis: tempAnalysisMap.get(`stylist:${photo.id}`) || photo.analysis,
        }))
        updatePhotos(nextPhotos)
      }

      const nextUploadedItems = buildUploadedItems(nextPhotos)
      const hasStandaloneUploadedOutfit = !validSelectedWardrobeIds.length && nextUploadedItems.length >= 2
      const wardrobeCandidates = validSelectedWardrobeIds.length
        ? items.filter((item) => validSelectedWardrobeIds.includes(item.id))
        : (hasStandaloneUploadedOutfit ? [] : items)

      const wardrobePhotoIds = [...new Set(wardrobeCandidates.map((item) => item.coverPhotoId).filter(Boolean))]
      const wardrobePhotoRecords = wardrobePhotoIds.length
        ? await loadPhotoRecords(profileId, wardrobePhotoIds)
        : []
      if (requestVersionRef.current !== requestVersion) return
      const photoById = new Map(wardrobePhotoRecords.map((record) => [record.id, record]))

      const wardrobeNeedingAnalysis = wardrobeCandidates.filter(
        (item) => !hasRequiredClothingMetadata(item) && !wardrobeAnalyses[item.id] && item.coverPhotoId,
      )

      let nextWardrobeAnalyses = wardrobeAnalyses
      if (wardrobeNeedingAnalysis.length) {
        const wardrobeEntries = wardrobeNeedingAnalysis.flatMap((item) => {
          const record = photoById.get(item.coverPhotoId)
          if (!record?.blob) return []
          return [{
            id: `wardrobe:${item.id}`,
            blob: record.blob,
            fileName: record.fileName || 'wardrobe-item.jpg',
          }]
        })
        if (wardrobeEntries.length) {
          setAnalysisProgress({
            completed: 0,
            total: wardrobeEntries.length,
            inFlightTarget: Math.min(1, wardrobeEntries.length),
            cachedCount: 0,
          })
          const wardrobeAnalysisMap = await analyzePhotoEntries(
            profileId,
            wardrobeEntries,
            (completed, total, meta = {}) => {
              if (requestVersionRef.current === requestVersion) {
                setAnalysisProgress({
                  completed,
                  total,
                  inFlightTarget: meta.inFlightTarget || completed,
                  cachedCount: meta.cachedCount || 0,
                })
              }
            },
          )
          if (requestVersionRef.current !== requestVersion) return
          nextWardrobeAnalyses = {
            ...wardrobeAnalyses,
            ...Object.fromEntries(wardrobeNeedingAnalysis.flatMap((item) => {
              const analysis = wardrobeAnalysisMap.get(`wardrobe:${item.id}`)
              return analysis ? [[item.id, analysis]] : []
            })),
          }
          setWardrobeAnalyses(nextWardrobeAnalyses)
        }
      }

      const uploadedById = new Map(nextUploadedItems.map((item) => [item.id, item]))
      const hydratedSelectedWardrobe = wardrobeCandidates
        .filter((item) => !uploadedById.has(item.id))
        .map((item) => {
          const analysis = nextWardrobeAnalyses[item.id]
          const photoRecord = photoById.get(item.coverPhotoId)
          return {
            ...item,
            category: recognizedValue(analysis?.category, item.category),
            colour: recognizedValue(analysis?.colour, item.colour),
            pattern: recognizedValue(analysis?.pattern, item.pattern),
            design: recognizedValue(analysis?.design, item.design),
            style: recognizedValue(analysis?.style, item.style),
            season: recognizedValue(analysis?.season, item.season),
            occasion: recognizedValue(analysis?.occasion, item.occasion),
            visualDescription: recognizedValue(analysis?.visualDescription, item.description),
            blob: photoRecord?.blob || null,
          }
        })

      const combinedPool = assignStylistLabels([
        ...uploadedById.values(),
        ...hydratedSelectedWardrobe,
      ])

      const candidateTops = combinedPool.filter((item) => item.category === 'Tops' && item.blob)
      const candidatePants = combinedPool.filter((item) => item.category === 'Bottoms' && item.blob)
      if (!candidateTops.length || !candidatePants.length) {
        const hasUnknownUploads = nextUploadedItems.some((item) => item.category === 'Unknown')
        throw new Error(
          hasUnknownUploads
            ? 'Gemini could not clearly recognize one or more clothing photos. Upload clearer photos of tops and pants.'
            : 'Upload at least one top and one pant (for example 3+ tops and 2+ pants) so Visual AI can compare combinations.',
        )
      }

      setAnalysisPhase('comparing')
      const candidatePool = [...candidateTops, ...candidatePants]
      const selectionCacheKey = `${occasion}|${season}|${candidatePool.map((item) => `${item.id}:${item.stylistLabel}:${item.category}:${item.blob?.size || 0}`).join(';')}`
      const selection = selectionCacheRef.current.has(selectionCacheKey)
        ? selectionCacheRef.current.get(selectionCacheKey)
        : await selectBestOutfitFromVision(candidatePool, { occasion, season })
      selectionCacheRef.current.set(selectionCacheKey, selection)
      if (requestVersionRef.current !== requestVersion) return

      const chosenTop = candidateTops.find((item) => item.id === selection.topId)
      const chosenPant = candidatePants.find((item) => item.id === selection.pantId)
      if (!chosenTop || !chosenPant) {
        throw new Error('Visual AI returned an outfit outside your current wardrobe. Please try again.')
      }

      const chosenPieces = [chosenTop, chosenPant]
      const currentInputKey = styleAroundInputKey({
        photos: nextPhotos,
        selectedWardrobeIds,
        occasion,
        season,
        items,
        wardrobeAnalyses: nextWardrobeAnalyses,
      })

      const nextBestOutfit = {
        id: chosenPieces.map((piece) => piece.id).sort().join(':'),
        itemIds: chosenPieces.map((piece) => piece.id),
        pieces: chosenPieces,
        topPiece: chosenTop,
        pantPiece: chosenPant,
        topLabel: chosenTop.stylistLabel,
        pantLabel: chosenPant.stylistLabel,
        combinedLabel: `${chosenTop.stylistLabel} + ${chosenPant.stylistLabel}`,
        headline: `${chosenTop.stylistLabel} + ${chosenPant.stylistLabel}`,
        name: `Best Outfit · ${chosenTop.stylistLabel} + ${chosenPant.stylistLabel}`,
        explanation: selection.explanation,
        reasons: selection.reasons,
        score: selection.score,
        comparedCount: selection.comparedCount,
        completeLookItems: [],
        completeLookLoading: true,
        isComplete: true,
        missingCategories: [],
        occasion: occasion || chosenTop.occasion || chosenPant.occasion || '',
      }

      // Display the selected best outfit immediately without waiting for Complete Your Look.
      setHasAnalyzedOnce(true)
      setBestOutfitState({
        key: currentInputKey,
        outfit: nextBestOutfit,
      })
      setAnalyzing(false)
      setAnalysisPhase('')

      completeLookFromVision(chosenPieces, { occasion, season })
        .then((completeLookResult) => {
          if (requestVersionRef.current !== requestVersion) return
          setBestOutfitState((current) => {
            if (current.key !== currentInputKey || !current.outfit) return current
            return {
              ...current,
              outfit: {
                ...current.outfit,
                completeLookItems: completeLookResult.recommendations || [],
                completeLookLoading: false,
              },
            }
          })
        })
        .catch(() => {
          if (requestVersionRef.current !== requestVersion) return
          setBestOutfitState((current) => {
            if (current.key !== currentInputKey || !current.outfit) return current
            return {
              ...current,
              outfit: {
                ...current.outfit,
                completeLookItems: [],
                completeLookLoading: false,
              },
            }
          })
        })
    } catch (analysisError) {
      if (requestVersionRef.current === requestVersion) {
        setBestOutfitState({ key: '', outfit: null })
        setError(describeError(analysisError))
      }
    } finally {
      if (requestVersionRef.current === requestVersion) {
        setAnalyzing(false)
        setAnalysisPhase('')
      }
    }
  }

  const handleFindMatches = () => {
    if (!focusedItemIds.length) {
      setError('Upload a clothing photo or select one or more pieces from My Wardrobe first.')
      return
    }
    if (analyzing) {
      setError('Photo analysis is already in progress. Please wait for it to finish.')
      return
    }
    if (!visionConsent) {
      setConsentChecked(false)
      setShowConsentPrompt(true)
      return
    }
    setError('')
    void generateMatches()
  }

  const confirmVisionConsent = () => {
    if (!consentChecked) {
      setError('Confirm consent before sending photos to Gemini.')
      return
    }
    try {
      localStorage.setItem('closetly-plus:gemini-vision-consent-v1', 'accepted')
    } catch {
      setError('Your consent could not be saved in this browser. Enable browser storage and try again.')
      return
    }
    setVisionConsent(true)
    setShowConsentPrompt(false)
    void generateMatches()
  }

  const handleAddToWardrobe = async () => {
    if (!selectedPhoto?.analysis || !CATEGORIES.includes(category)) {
      setError('Gemini could not identify a clothing category for this photo. Try a clearer clothing photo before adding it to My Wardrobe.')
      return
    }
    setSavingToWardrobe(true)
    setError('')
    try {
      const photoItem = {
        ...(selectedPhoto.savedItem || {}),
        id: selectedPhoto.savedItem?.id || selectedPhoto.id,
        name: selectedPhoto.savedItem?.name || recognizedValue(selectedPhoto.analysis.name) || selectedPhoto.stylistLabel,
        category,
        colour: recognizedValue(selectedPhoto.analysis.colour, selectedPhoto.savedItem?.colour),
        pattern: recognizedValue(selectedPhoto.analysis.pattern, selectedPhoto.savedItem?.pattern),
        style: recognizedValue(selectedPhoto.analysis.style, selectedPhoto.savedItem?.style),
        season: recognizedValue(selectedPhoto.analysis.season, selectedPhoto.savedItem?.season),
        occasion: recognizedValue(selectedPhoto.analysis.occasion, selectedPhoto.savedItem?.occasion),
        photoIds: selectedPhoto.savedItem?.photoIds || [],
        coverPhotoId: selectedPhoto.savedItem?.coverPhotoId || '',
        coverUrl: selectedPhoto.url,
        blob: selectedPhoto.blob,
        fileName: selectedPhoto.fileName,
        mimeType: selectedPhoto.mimeType,
        createdAt: selectedPhoto.savedItem?.createdAt || selectedPhoto.createdAt,
        isTemporary: !selectedPhoto.savedItem,
      }
      const result = await onAddToWardrobe(photoItem)
      updatePhotos((previous) => previous.map((photo) => (
        photo.id === selectedPhotoId
          ? {
            ...photo,
            savedItem: result.item,
            itemName: result.item.name,
          }
          : photo
      )))
      setError(result.alreadySaved ? `This photo is already saved as “${result.item.name}”.` : '')
    } catch (saveError) {
      setError(describeError(saveError))
    } finally {
      setSavingToWardrobe(false)
    }
  }

  return (
    <section className="style-around-item" aria-labelledby="style-around-item-heading">
      <div className="style-around-heading">
        <div>
          <p className="wardrobe-kicker">Visual AI Stylist</p>
          <h3 id="style-around-item-heading">Upload Tops &amp; Pants — Single Best Outfit</h3>
          <p>Upload multiple clothing photos (for example 3+ tops and 2+ pants). Gemini Visual AI inspects every photo&apos;s colours, patterns, design, and style, compares every top-and-pant pair, and selects only the single best outfit.</p>
        </div>
      </div>
      <div className="style-around-content">
        <div className="style-around-upload">
          <div className="style-around-upload-actions">
            <button type="button" className="wardrobe-button wardrobe-button-outline" onClick={() => { setError(''); setCameraActive((active) => !active) }}>
              <WardrobeIcon name="camera" size={20} /> {cameraActive ? 'Close Camera' : 'Take a Photo'}
            </button>
            <button type="button" className="wardrobe-button wardrobe-button-outline" onClick={() => galleryInputRef.current?.click()} disabled={analyzing}>
              <WardrobeIcon name="upload" size={20} /> Upload Clothing Photos
            </button>
            <input ref={galleryInputRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple onChange={(event) => { handleFiles(Array.from(event.currentTarget.files || [])); event.currentTarget.value = '' }} />
          </div>
          <div className="stylist-preferences stylist-inline-preferences">
            <label className="filter-field"><span>Occasion</span><select value={occasion} onChange={(event) => { onOccasionChange(event.target.value); setBestOutfitState({ key: '', outfit: null }) }}><option value="">Any occasion</option>{OCCASIONS.map((option) => <option key={option}>{option}</option>)}</select></label>
            <label className="filter-field"><span>Season</span><select value={season} onChange={(event) => { onSeasonChange(event.target.value); setBestOutfitState({ key: '', outfit: null }) }}><option value="">Any season</option>{SEASONS.map((option) => <option key={option}>{option}</option>)}</select></label>
          </div>
          <label className="style-around-duplicate-option">
            <input type="checkbox" checked={allowDuplicatePhotos} onChange={(event) => setAllowDuplicatePhotos(event.target.checked)} />
            <span>Allow intentional duplicates</span>
          </label>
          <p className="style-around-privacy-note">Photos are sent to Gemini Visual AI only after your consent. Closetly displays only your original uploaded photos and never fabricates outfits if AI analysis fails.</p>
          {cameraActive && <div className="camera-panel style-around-camera-panel">
            <video ref={videoRef} autoPlay muted playsInline aria-label="Live camera preview for styling" />
            <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={captureCameraPhoto}><WardrobeIcon name="camera" size={16} /> Capture Photo</button>
          </div>}
          {items.length > 0 && (
            <fieldset className="style-around-wardrobe-picker">
              <legend>Also compare with My Wardrobe</legend>
              <div className="style-around-wardrobe-grid">
                {items.map((item) => (
                  <label className={`style-around-wardrobe-item${selectedWardrobeIds.includes(item.id) ? ' is-selected' : ''}`} key={item.id}>
                    <input
                      type="checkbox"
                      checked={selectedWardrobeIds.includes(item.id)}
                      onChange={() => toggleWardrobeItemForMatching(item.id)}
                    />
                    {item.coverUrl
                      ? <img src={item.coverUrl} alt="" />
                      : <span className="missing-cover"><WardrobeIcon name="dress" size={18} /></span>}
                    <span><strong>{item.name}</strong><small>{item.category} · {item.colour || 'Colour unknown'}</small></span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {labeledPhotos.length > 0 && (
            <div className="style-around-photo-list" aria-label="Uploaded clothing photos">
              <p className="style-around-photo-list-heading">
                Your uploaded photos <span>{labeledPhotos.length}</span>
                {(topCount > 0 || pantCount > 0) && (
                  <span className="style-around-category-counts"> · {topCount} Top{topCount === 1 ? '' : 's'} · {pantCount} Pant{pantCount === 1 ? '' : 's'}</span>
                )}
              </p>
              <div className="style-around-photo-grid">
                {labeledPhotos.map((photo) => (
                  <article className={`style-around-photo-card${photo.id === selectedPhotoId ? ' is-selected' : ''}`} key={photo.id}>
                    <button
                      type="button"
                      className="style-around-photo-select"
                      aria-pressed={photo.id === selectedPhotoId}
                      aria-label={`Select ${photo.stylistLabel}`}
                      onClick={() => { setSelectedPhotoId(photo.id); setError('') }}
                    >
                      <span className="style-around-photo-number">{photo.stylistLabel}</span>
                      <img src={photo.url} alt={`${photo.stylistLabel} uploaded clothing`} />
                      <span className="style-around-photo-name">{photo.stylistLabel}</span>
                      <span className="style-around-photo-category">
                        {photo.analysis
                          ? `${recognizedValue(photo.analysis.colour, photo.analysis.category)}${recognizedValue(photo.analysis.pattern) ? ` · ${photo.analysis.pattern}` : ''}`
                          : 'Ready for AI analysis'}
                      </span>
                    </button>
                    <button type="button" className="style-around-photo-remove" aria-label={`Remove ${photo.stylistLabel}`} onClick={() => removePhoto(photo.id)} disabled={analyzing}>Remove</button>
                  </article>
                ))}
              </div>
            </div>
          )}
          {selectedPhoto && (
            <>
              <div className="style-around-photo-preview">
                <img src={selectedPhoto.url} alt={`Selected clothing item: ${selectedPhoto.stylistLabel}`} />
                <span>{selectedPhoto.stylistLabel}</span>
              </div>
              <div className="style-around-analysis" aria-live="polite">
                <strong>Gemini visual analysis</strong>
                {selectedPhoto.analysis
                  ? <p>{selectedPhoto.analysis.name} · {selectedPhoto.analysis.category} · {recognizedValue(selectedPhoto.analysis.colour, 'Colour unknown')} · {recognizedValue(selectedPhoto.analysis.pattern, 'Pattern unknown')} · {recognizedValue(selectedPhoto.analysis.style, 'Style unknown')}</p>
                  : <p>This photo will be analyzed when you find your best outfit.</p>}
                {selectedPhoto.analysis?.design && <p>Design: {selectedPhoto.analysis.design}</p>}
                {selectedPhoto.analysis?.visualDescription && <p>{selectedPhoto.analysis.visualDescription}</p>}
              </div>
            </>
          )}
          {analyzing && (
            <p className="wardrobe-status" role="status">
              {analysisPhase === 'comparing'
                ? 'Comparing every top-and-pant combination with Gemini Visual AI…'
                : `Analyzing photos with Gemini Visual AI: ${analysisProgress.completed} of ${analysisProgress.total} complete…`}
            </p>
          )}
          {error && <p className="wardrobe-alert" role="alert">{error}</p>}
          <div className="style-around-actions">
            <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={handleFindMatches} disabled={!focusedItemIds.length || analysisPending}>
              <WardrobeIcon name="sparkle" size={16} /> {analyzing ? (analysisPhase === 'comparing' ? 'Comparing Combinations…' : 'Analyzing Photos…') : (hasAnalyzedOnce ? 'Re-analyze & Find Best Outfit' : 'Find Best Outfit')}
            </button>
            {selectedPhoto && (selectedPhoto.savedItem
              ? <span className="style-around-saved-label">Already in My Wardrobe</span>
              : <button type="button" className="wardrobe-button wardrobe-button-text" onClick={handleAddToWardrobe} disabled={savingToWardrobe || analyzing || !CATEGORIES.includes(category)}>
                {savingToWardrobe ? 'Saving…' : '+ Add Selected Photo to My Wardrobe'}
              </button>)}
          </div>
        </div>
        {focusedItemIds.length ? (
          <div className="style-around-results" aria-live="polite">
            {analyzing ? (
              <div className="style-around-result-prompt">
                <span className="wardrobe-loading-spinner" />
                <p>
                  {analysisPhase === 'comparing'
                    ? 'Comparing top-and-pant combinations for your single best outfit…'
                    : analysisProgress.total > 0
                      ? `Analyzing ${Math.max(1, Math.min(analysisProgress.total, analysisProgress.inFlightTarget || analysisProgress.completed || 1))} of ${analysisProgress.total} photos${analysisProgress.cachedCount > 0 ? ` (${analysisProgress.cachedCount} cached)` : ''}…`
                      : 'Examining every uploaded photo for colours, patterns, design, and style…'}
                </p>
              </div>
            ) : error ? (
              <div className="stylist-empty-state">
                <h3>Visual AI could not select an outfit.</h3>
                <p>{error}</p>
              </div>
            ) : hasGenerated && bestOutfit ? (
              <section className="best-outfit-section" aria-labelledby="your-best-outfit-heading">
                <div className="best-outfit-banner">
                  <div>
                    <span className="best-match-label"><WardrobeIcon name="sparkle" size={13} /> Visual AI Selection · {bestOutfit.comparedCount} combination{bestOutfit.comparedCount === 1 ? '' : 's'} compared</span>
                    <h2 id="your-best-outfit-heading" className="best-outfit-title">YOUR BEST OUTFIT</h2>
                    <p className="best-outfit-pair-label">{bestOutfit.combinedLabel}</p>
                  </div>
                  <span className="match-score"><strong>{bestOutfit.score}%</strong><small>visual match</small></span>
                </div>

                <div className="best-outfit-showcase">
                  <article className="best-outfit-garment">
                    <div className="best-outfit-photo-frame">
                      {bestOutfit.topPiece.coverUrl
                        ? <img src={bestOutfit.topPiece.coverUrl} alt={`${bestOutfit.topLabel}: ${bestOutfit.topPiece.name}`} />
                        : <div className="missing-cover"><WardrobeIcon name="dress" size={32} /></div>}
                      <span className="best-outfit-garment-badge">{bestOutfit.topLabel}</span>
                    </div>
                    <div className="best-outfit-garment-meta">
                      <strong>{bestOutfit.topLabel}</strong>
                      <span>{[bestOutfit.topPiece.colour, bestOutfit.topPiece.pattern, bestOutfit.topPiece.style].filter(Boolean).join(' · ') || bestOutfit.topPiece.name}</span>
                    </div>
                  </article>

                  <span className="best-outfit-plus" aria-hidden="true">+</span>

                  <article className="best-outfit-garment">
                    <div className="best-outfit-photo-frame">
                      {bestOutfit.pantPiece.coverUrl
                        ? <img src={bestOutfit.pantPiece.coverUrl} alt={`${bestOutfit.pantLabel}: ${bestOutfit.pantPiece.name}`} />
                        : <div className="missing-cover"><WardrobeIcon name="dress" size={32} /></div>}
                      <span className="best-outfit-garment-badge">{bestOutfit.pantLabel}</span>
                    </div>
                    <div className="best-outfit-garment-meta">
                      <strong>{bestOutfit.pantLabel}</strong>
                      <span>{[bestOutfit.pantPiece.colour, bestOutfit.pantPiece.pattern, bestOutfit.pantPiece.style].filter(Boolean).join(' · ') || bestOutfit.pantPiece.name}</span>
                    </div>
                  </article>
                </div>

                <div className="best-outfit-why">
                  <h3>Why {bestOutfit.combinedLabel} looks best together</h3>
                  <p className="best-outfit-explanation">{bestOutfit.explanation}</p>
                  {bestOutfit.reasons?.length > 0 && (
                    <ul className="recommendation-reasons">
                      {bestOutfit.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                    </ul>
                  )}
                </div>

                <div className="recommendation-actions">
                  <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={() => onWear(bestOutfit)}>Wear This Outfit</button>
                  <button
                    type="button"
                    className="wardrobe-button wardrobe-button-outline"
                    onClick={() => onSave(bestOutfit)}
                    disabled={savedOutfits.some((outfit) => (
                      outfit.itemIds.length === bestOutfit.itemIds.length
                      && outfit.itemIds.every((id) => bestOutfit.itemIds.includes(id))
                    ))}
                  >
                    {savedOutfits.some((outfit) => (
                      outfit.itemIds.length === bestOutfit.itemIds.length
                      && outfit.itemIds.every((id) => bestOutfit.itemIds.includes(id))
                    )) ? 'Saved' : 'Save Outfit'}
                  </button>
                  <button type="button" className="wardrobe-button wardrobe-button-text" onClick={() => onDetails(bestOutfit)}>View Outfit Details <WardrobeIcon name="arrow" size={14} /></button>
                </div>

                <section className="complete-look-section" aria-labelledby="complete-look-heading">
                  <div className="complete-look-header">
                    <p className="wardrobe-kicker">Matched from our curated shop</p>
                    <h2 id="complete-look-heading">COMPLETE YOUR LOOK</h2>
                    <p>Shop real pieces from our admin-curated collection matched to your recommended outfit.</p>
                  </div>

                  {lookCartNotice && <p className="wardrobe-notice" role="status">{lookCartNotice}</p>}
                  {lookCartError && <p className="vision-error" role="alert">{lookCartError}</p>}

                  {bestOutfit.completeLookLoading ? (
                    <p className="complete-look-empty">Finding matching pieces from our curated shop…</p>
                  ) : !bestOutfit.completeLookItems?.length ? (
                    <p className="complete-look-empty">No matching products available right now.</p>
                  ) : (
                    <div className="complete-look-grid">
                      {bestOutfit.completeLookItems.map(({ product, reason }) => {
                        const selectedSize = completeLookSizes[product.id] || product.sizes?.[0] || ''
                        const inStock = product.isAvailable && product.stock > 0
                        const productUrl = `/shop?product=${encodeURIComponent(product.id)}`
                        return (
                          <article key={product.id} className="complete-look-card">
                            <a
                              className="complete-look-image-wrap"
                              href={productUrl}
                              onClick={(event) => {
                                if (!onNavigate) return
                                event.preventDefault()
                                onNavigate(productUrl)
                              }}
                            >
                              <img src={product.imageUrl} alt={product.name} loading="lazy" />
                              <span>{product.category}</span>
                            </a>
                            <div className="complete-look-card-body">
                              <div className="complete-look-title-row">
                                <strong>{product.name}</strong>
                                <span>₹{Number(product.price || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                              </div>
                              <p>{reason}</p>
                              {Array.isArray(product.sizes) && product.sizes.length > 0 && (
                                <div className="complete-look-sizes" role="group" aria-label={`Sizes for ${product.name}`}>
                                  {product.sizes.map((size) => (
                                    <button
                                      key={size}
                                      type="button"
                                      className={`complete-look-size-btn${selectedSize === size ? ' is-selected' : ''}`}
                                      onClick={() => setCompleteLookSizes((current) => ({ ...current, [product.id]: size }))}
                                      disabled={!inStock}
                                    >
                                      {size}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <div className="complete-look-card-actions">
                                <button
                                  type="button"
                                  className="wardrobe-button wardrobe-button-outline"
                                  onClick={() => {
                                    if (onNavigate) onNavigate(productUrl)
                                    else window.location.assign(productUrl)
                                  }}
                                >
                                  View Product
                                </button>
                                <button
                                  type="button"
                                  className="wardrobe-button wardrobe-button-dark"
                                  disabled={!inStock || addingLookProductId === product.id}
                                  onClick={async () => {
                                    setLookCartError('')
                                    setLookCartNotice('')
                                    if (!selectedSize) {
                                      setLookCartError(`Please choose a size for ${product.name}.`)
                                      return
                                    }
                                    setAddingLookProductId(product.id)
                                    try {
                                      await addToCart({ productId: product.id, size: selectedSize, quantity: 1 })
                                      setLookCartNotice(`${product.name} (Size ${selectedSize}) added to your shopping cart.`)
                                    } catch (cartErr) {
                                      setLookCartError(cartErr.message || 'Could not add item to cart.')
                                    } finally {
                                      setAddingLookProductId('')
                                    }
                                  }}
                                >
                                  {!inStock ? 'Out of Stock' : addingLookProductId === product.id ? 'Adding…' : 'Add to Cart'}
                                </button>
                              </div>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  )}
                </section>
              </section>
            ) : (
              <div className="style-around-result-prompt">
                <WardrobeIcon name="sparkle" size={28} />
                <p>Click <strong>{hasAnalyzedOnce ? 'Re-analyze & Find Best Outfit' : 'Find Best Outfit'}</strong> to examine your photos with Gemini Visual AI and display your single best top-and-pant combination here.</p>
              </div>
            )}
          </div>
        ) : (
          <div className="style-around-results style-around-result-prompt">
            <WardrobeIcon name="hanger" size={30} />
            <p>Upload multiple clothing photos (for example 3+ tops and 2+ pants) to find your single best outfit.</p>
          </div>
        )}
      </div>
      {showConsentPrompt && (
        <div className="vision-consent-backdrop">
          <section className="vision-consent-dialog" role="dialog" aria-modal="true" aria-labelledby="vision-consent-heading">
            <p className="wardrobe-kicker">Your photos, your choice</p>
            <h4 id="vision-consent-heading">Allow photo analysis with Gemini?</h4>
            <p>To recognize clothing details, Closetly will send all temporary Stylist photos and the cover photos in My Wardrobe to Google Gemini. The Closetly backend processes images in memory and does not save them. Google’s handling is subject to its <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">Gemini API terms</a>.</p>
            <label>
              <input type="checkbox" checked={consentChecked} onChange={(event) => setConsentChecked(event.target.checked)} />
              <span>I agree to send these photos to Gemini for clothing analysis.</span>
            </label>
            <div className="vision-consent-actions">
              <button type="button" className="wardrobe-button wardrobe-button-outline" onClick={() => setShowConsentPrompt(false)}>Not now</button>
              <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={confirmVisionConsent} disabled={!consentChecked}>Continue</button>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}

function WardrobePage({ initialSection = 'wardrobe', onNavigate }) {
  const { user } = useAuth()
  const directStylistMode = initialSection === 'stylist'
  const [profileId, setProfileId] = useState('')
  const [items, setItems] = useState([])
  const [savedOutfits, setSavedOutfits] = useState([])
  const [loading, setLoading] = useState(true)
  const [pageError, setPageError] = useState('')
  const [notice, setNotice] = useState('')
  const [activeSection, setActiveSection] = useState(initialSection)
  const [editorState, setEditorState] = useState(null)
  const [detailItem, setDetailItem] = useState(null)
  const [detailOutfit, setDetailOutfit] = useState(null)
  const [deleteCandidate, setDeleteCandidate] = useState(null)
  const [busyItemId, setBusyItemId] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [colourFilter, setColourFilter] = useState('')
  const [seasonFilter, setSeasonFilter] = useState('')
  const [occasionFilter, setOccasionFilter] = useState('')
  const [sortOrder, setSortOrder] = useState('recent')
  const [stylistOccasion, setStylistOccasion] = useState('')
  const [stylistSeason, setStylistSeason] = useState('')
  const [wornOutfit, setWornOutfit] = useState(null)
  const coverUrlsRef = useRef(new Set())

  const refreshData = useCallback(async (userId) => {
    const data = await loadWardrobe(userId)
    const coverIds = [...new Set(data.items.map((item) => item.coverPhotoId).filter(Boolean))]
    const savedOutfitPhotoIds = data.outfits.flatMap((outfit) => (
      outfit.temporaryPieces?.length
        ? outfit.temporaryPieces.map((piece) => piece.photoId)
        : [outfit.temporaryPiece?.photoId]
    )).filter(Boolean)
    const photoRecords = await loadPhotoRecords(userId, [...coverIds, ...savedOutfitPhotoIds])
    const photoMap = new Map(photoRecords.map((record) => [record.id, record]))
    const nextUrls = new Set()
    const hydratedItems = data.items.map((item) => {
      const cover = photoMap.get(item.coverPhotoId)
      let coverUrl = ''
      if (cover?.blob) {
        coverUrl = URL.createObjectURL(cover.blob)
        nextUrls.add(coverUrl)
      }
      return { ...item, coverUrl }
    })
    const hydratedOutfits = data.outfits.map((outfit) => {
      const temporaryPieces = outfit.temporaryPieces?.length
        ? outfit.temporaryPieces
        : outfit.temporaryPiece ? [outfit.temporaryPiece] : []
      if (!temporaryPieces.length) return outfit
      const hydratedPieces = temporaryPieces.map((piece) => {
        const photo = photoMap.get(piece.photoId)
        if (!photo?.blob) return piece
        const coverUrl = URL.createObjectURL(photo.blob)
        nextUrls.add(coverUrl)
        return { ...piece, coverUrl }
      })
      return {
        ...outfit,
        temporaryPieces: hydratedPieces,
        ...(outfit.temporaryPiece ? { temporaryPiece: hydratedPieces[0] } : {}),
      }
    })

    coverUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    coverUrlsRef.current = nextUrls
    setItems(hydratedItems)
    setSavedOutfits(hydratedOutfits)
    return { items: hydratedItems, outfits: hydratedOutfits }
  }, [])

  useEffect(() => {
    let active = true
    async function initialize() {
      try {
        const userId = user?.id || getLocalProfileId()
        if (!active) return
        setProfileId(userId)
        await refreshData(userId)
      } catch (error) {
        if (active) setPageError(describeError(error))
      } finally {
        if (active) setLoading(false)
      }
    }

    initialize()
    return () => {
      active = false
      coverUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      coverUrlsRef.current.clear()
    }
  }, [refreshData, user?.id])

  const itemCount = items.length
  const favouriteCount = items.filter((item) => item.isFavourite).length
  const orderedItems = useMemo(() => [...items].sort((first, second) => {
    const difference = new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime()
    return sortOrder === 'oldest' ? -difference : difference
  }), [items, sortOrder])
  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase()
    return orderedItems.filter((item) => {
      const matchesSearch = !query || `${item.name} ${item.brand || ''}`.toLowerCase().includes(query)
      return matchesSearch
        && (!categoryFilter || item.category === categoryFilter)
        && (!colourFilter || item.colour === colourFilter)
        && (!seasonFilter || item.season === seasonFilter)
        && (!occasionFilter || item.occasion === occasionFilter)
    })
  }, [orderedItems, search, categoryFilter, colourFilter, seasonFilter, occasionFilter])
  const colourOptions = useMemo(() => [...new Set(items.map((item) => item.colour).filter(Boolean))].sort(), [items])

  const reportError = (error) => {
    setNotice('')
    setPageError(describeError(error))
  }

  const openEditor = (item = null) => {
    setPageError('')
    setEditorState({ item })
  }

  const handleSaveItem = async (record, photos, removedPhotoIds) => {
    const metadata = withoutCoverUrl(record)
    await saveClothingItem(profileId, metadata, photos, removedPhotoIds)
    await refreshData(profileId)
    setEditorState(null)
    setPageError('')
    setNotice(`${record.name} ${items.some((item) => item.id === record.id) ? 'saved in' : 'added to'} your wardrobe.`)
  }

  const handleSaveBatchItems = async (entries, onProgress) => {
    await saveClothingItems(profileId, entries, onProgress)
    await refreshData(profileId)
    setEditorState(null)
    setPageError('')
    setNotice(`${entries.length} clothing ${entries.length === 1 ? 'item was' : 'items were'} added to your wardrobe.`)
  }

  const handleFavourite = async (item) => {
    if (busyItemId) return
    setBusyItemId(item.id)
    try {
      await saveClothingItem(profileId, {
        ...withoutCoverUrl(item),
        isFavourite: !item.isFavourite,
        updatedAt: new Date().toISOString(),
      }, item.photoIds.map((id) => ({ id, isNew: false })))
      await refreshData(profileId)
      setPageError('')
    } catch (error) {
      reportError(error)
    } finally {
      setBusyItemId('')
    }
  }

  const confirmDelete = async () => {
    if (!deleteCandidate) return
    setBusyItemId(deleteCandidate.id)
    try {
      await removeClothingItem(profileId, deleteCandidate.id)
      await refreshData(profileId)
      setNotice(`${deleteCandidate.name} was removed from your wardrobe. Any saved outfits that used it were removed too.`)
      setDeleteCandidate(null)
      if (detailItem?.id === deleteCandidate.id) setDetailItem(null)
      setPageError('')
    } catch (error) {
      reportError(error)
    } finally {
      setBusyItemId('')
    }
  }

  const handleSaveOutfit = async (recommendation) => {
    const temporaryPieces = recommendation.pieces.filter((piece) => piece.isTemporary)
    const temporaryPhotos = temporaryPieces.map((piece) => ({
      id: piece.id,
      blob: piece.blob,
      mimeType: piece.mimeType,
      fileName: piece.fileName,
      createdAt: piece.createdAt,
    }))
    const alreadySaved = savedOutfits.some((outfit) => (
      outfit.itemIds.length === recommendation.itemIds.length
      && outfit.itemIds.every((id) => recommendation.itemIds.includes(id))
    ))
    if (alreadySaved) return
    const outfit = {
      id: createId(),
      name: recommendation.name,
      itemIds: recommendation.itemIds,
      occasion: recommendation.occasion,
      score: recommendation.score,
      explanation: recommendation.explanation || '',
      reasons: recommendation.reasons,
      createdAt: new Date().toISOString(),
      ...(temporaryPieces.length ? {
        temporaryPieces: temporaryPieces.map((piece) => ({
          id: piece.id,
          name: piece.name,
          stylistLabel: piece.stylistLabel || '',
          category: piece.category,
          colour: piece.colour,
          pattern: piece.pattern,
          style: piece.style,
          season: piece.season,
          occasion: piece.occasion,
        })),
      } : {}),
    }
    try {
      await saveOutfit(profileId, outfit, temporaryPhotos)
      await refreshData(profileId)
      setNotice(`${outfit.name} is saved to your outfits.`)
      setPageError('')
    } catch (error) {
      reportError(error)
    }
  }

  const handleAddStylistItemToWardrobe = async (temporaryItem) => {
    const existing = await findDuplicatePhotoItem(profileId, items, temporaryItem.blob)
    if (existing) return { item: existing, alreadySaved: true }

    const photoId = createId()
    const now = new Date().toISOString()
    const metadata = withoutCoverUrl({
      ...temporaryItem,
      id: createId(),
      isTemporary: false,
      isFavourite: false,
      createdAt: now,
      updatedAt: now,
      photoIds: [photoId],
      coverPhotoId: photoId,
    })
    await saveClothingItem(profileId, metadata, [{
      id: photoId,
      blob: temporaryItem.blob,
      mimeType: temporaryItem.mimeType,
      fileName: temporaryItem.fileName,
      createdAt: now,
      isNew: true,
    }])
    const data = await refreshData(profileId)
    const savedItem = data.items.find((item) => item.id === metadata.id)
    if (!savedItem) throw new Error('The uploaded item was not found after saving. Please refresh your wardrobe.')
    setNotice(`${savedItem.name} added to your wardrobe.`)
    return { item: savedItem, alreadySaved: false }
  }

  const handleRemoveOutfit = async (outfit) => {
    try {
      await removeSavedOutfit(profileId, outfit.id)
      await refreshData(profileId)
      setNotice(`${outfit.name} was removed from saved outfits.`)
      setPageError('')
    } catch (error) {
      reportError(error)
    }
  }

  const setAsWorn = (outfit) => {
    const worn = { name: outfit.name, itemIds: outfit.itemIds, date: new Date().toLocaleDateString() }
    setWornOutfit(worn)
    setNotice(`${outfit.name} is set as today's look.`)
  }

  const clearFilters = () => {
    setSearch('')
    setCategoryFilter('')
    setColourFilter('')
    setSeasonFilter('')
    setOccasionFilter('')
  }

  const isFiltered = Boolean(search || categoryFilter || colourFilter || seasonFilter || occasionFilter)
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const getOutfitPieces = (outfit) => {
    const temporaryPieces = outfit.temporaryPieces?.length
      ? outfit.temporaryPieces
      : outfit.temporaryPiece ? [outfit.temporaryPiece] : []
    const temporaryById = new Map(temporaryPieces.map((piece) => [piece.id, piece]))
    return outfit.itemIds
      .map((id) => itemById.get(id) || temporaryById.get(id))
      .filter(Boolean)
  }

  if (loading) {
    return <div className="wardrobe-loading"><span className="wardrobe-loading-spinner" /><p>Opening your wardrobe…</p></div>
  }

  return (
    <div className={`wardrobe-app${directStylistMode ? ' is-stylist-page' : ''}`}>
      <SiteHeader
        currentPath={directStylistMode ? '/outfit-planner' : '/wardrobe'}
        onNavigate={onNavigate}
      />

      <main className="wardrobe-main">
        <section className="wardrobe-intro">
          <div>
            {directStylistMode ? (
              <>
                <p className="wardrobe-kicker">Outfit Planner · AI Outfit Stylist</p>
                <h1>Plan a look for <em>today.</em></h1>
                <p>Upload your tops and pants to let Gemini Visual AI inspect every piece, compare every combination, and choose your single best outfit.</p>
              </>
            ) : (
              <>
                <p className="wardrobe-kicker">Your digital wardrobe</p>
                <h1>A little more <em>you.</em></h1>
                <p>Upload, organize, and manage your personal clothing photos in one thoughtful space.</p>
              </>
            )}
          </div>
          {!directStylistMode && (
            <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={() => openEditor()}>
              <WardrobeIcon name="plus" size={17} /> Add Clothes
            </button>
          )}
        </section>

        {pageError && <p className="wardrobe-alert page-alert" role="alert">{pageError}</p>}
        {notice && <p className="wardrobe-notice" role="status">{notice}<button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}><WardrobeIcon name="close" size={14} /></button></p>}
        {wornOutfit && <p className="worn-outfit-note"><WardrobeIcon name="calendar" size={16} /> Today’s look: <strong>{wornOutfit.name}</strong> · {wornOutfit.date}</p>}

        {!directStylistMode && (
          <>
            <section className="wardrobe-stat-grid" aria-label="Wardrobe summary">
              <article className="wardrobe-stat-card"><span>Total clothing items</span><strong>{itemCount}</strong><small>Your personal collection</small></article>
              <article className="wardrobe-stat-card"><span>Favourite items</span><strong>{favouriteCount}</strong><small>Pieces you love most</small></article>
              <article className="wardrobe-stat-card"><span>Saved outfits</span><strong>{savedOutfits.length}</strong><small>Looks to wear again</small></article>
            </section>

            <nav className="wardrobe-section-tabs" aria-label="Wardrobe sections">
              <button type="button" className={activeSection === 'wardrobe' ? 'is-active' : ''} onClick={() => setActiveSection('wardrobe')}>My Wardrobe <span>{itemCount}</span></button>
              <button type="button" className={activeSection === 'saved' ? 'is-active' : ''} onClick={() => setActiveSection('saved')}>Saved Outfits <span>{savedOutfits.length}</span></button>
            </nav>
          </>
        )}

        {activeSection === 'wardrobe' && (
          itemCount === 0
            ? <EmptyWardrobe onAdd={() => openEditor()} />
            : (
              <section className="wardrobe-dashboard" aria-labelledby="clothing-gallery-heading">
                <div className="wardrobe-dashboard-actions">
                  <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={() => openEditor()}>
                    <WardrobeIcon name="plus" size={17} /> Add Clothes
                  </button>
                </div>
                <div className="recently-added-section">
                  <div className="wardrobe-section-heading">
                    <div><p className="wardrobe-kicker">Freshly added</p><h2>Recently added</h2></div>
                    <span>{Math.min(itemCount, 3)} of {itemCount} pieces</span>
                  </div>
                  <div className="recent-items-row">
                    {items.slice().sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt)).slice(0, 3).map((item) => (
                      <button type="button" className="recent-item" key={item.id} onClick={() => setDetailItem(item)}>
                        {item.coverUrl ? <img src={item.coverUrl} alt="" loading="lazy" /> : <span className="missing-cover"><WardrobeIcon name="dress" size={20} /></span>}
                        <span><strong>{item.name}</strong><small>{item.category}</small></span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wardrobe-section-heading gallery-heading">
                  <div><p className="wardrobe-kicker">Your own pieces</p><h2 id="clothing-gallery-heading">The collection</h2></div>
                  <span>{filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'}</span>
                </div>

                <div className="wardrobe-filter-bar">
                  <label className="wardrobe-search">
                    <WardrobeIcon name="search" size={17} />
                    <span className="visually-hidden">Search by clothing name or brand</span>
                    <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or brand" />
                  </label>
                  <label className="filter-field"><span>Category</span><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">All categories</option>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label>
                  <label className="filter-field"><span>Colour</span><select value={colourFilter} onChange={(event) => setColourFilter(event.target.value)}><option value="">All colours</option>{colourOptions.map((colour) => <option key={colour}>{colour}</option>)}</select></label>
                  <label className="filter-field"><span>Season</span><select value={seasonFilter} onChange={(event) => setSeasonFilter(event.target.value)}><option value="">All seasons</option>{SEASONS.map((season) => <option key={season}>{season}</option>)}</select></label>
                  <label className="filter-field"><span>Occasion</span><select value={occasionFilter} onChange={(event) => setOccasionFilter(event.target.value)}><option value="">All occasions</option>{OCCASIONS.map((occasion) => <option key={occasion}>{occasion}</option>)}</select></label>
                  <label className="filter-field sort-field"><span>Sort by</span><select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}><option value="recent">Recently Added</option><option value="oldest">Oldest First</option></select></label>
                  {isFiltered && <button type="button" className="clear-filters" onClick={clearFilters}>Clear filters</button>}
                </div>

                {filteredItems.length > 0 ? (
                  <div className="clothing-grid">
                    {filteredItems.map((item) => (
                      <ClothingCard
                        key={item.id}
                        item={item}
                        onFavourite={handleFavourite}
                        onDetails={setDetailItem}
                        onEdit={openEditor}
                        onDelete={setDeleteCandidate}
                        busy={busyItemId === item.id}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="no-filter-results"><WardrobeIcon name="search" size={24} /><h3>No pieces found</h3><p>Try a different search or clear your filters.</p><button type="button" onClick={clearFilters}>Clear filters</button></div>
                )}
              </section>
            )
        )}

        {activeSection === 'stylist' && (
          <section className="stylist-section" aria-labelledby="stylist-heading">
            {!directStylistMode && (
              <div className="stylist-intro">
                <div><p className="wardrobe-kicker">Styled from what you own</p><h2 id="stylist-heading">Your AI Outfit Stylist</h2><p>Gemini Visual AI inspects every uploaded photo for colours, patterns, design, and style, compares every top-and-pant combination, and selects only your single best outfit using your real photos.</p></div>
                <button type="button" className="wardrobe-button wardrobe-button-dark stylist-add-clothes" onClick={() => openEditor()}>
                  <WardrobeIcon name="plus" size={17} /> Add Clothes
                </button>
              </div>
            )}
            <StyleAroundItem
              profileId={profileId}
              items={items}
              savedOutfits={savedOutfits}
              occasion={stylistOccasion}
              season={stylistSeason}
              onOccasionChange={setStylistOccasion}
              onSeasonChange={setStylistSeason}
              onAddToWardrobe={handleAddStylistItemToWardrobe}
              onSave={handleSaveOutfit}
              onWear={setAsWorn}
              onDetails={setDetailOutfit}
              onNavigate={onNavigate}
            />
          </section>
        )}

        {activeSection === 'saved' && (
          <section className="saved-outfits-section" aria-labelledby="saved-outfits-heading">
            <div className="wardrobe-section-heading"><div><p className="wardrobe-kicker">Looks to come back to</p><h2 id="saved-outfits-heading">Saved Outfits</h2></div><span>{savedOutfits.length} saved</span></div>
            {savedOutfits.length ? (
              <div className="saved-outfit-grid">
                {savedOutfits.map((outfit) => {
                  const pieces = getOutfitPieces(outfit)
                  return (
                    <article className="saved-outfit-card" key={outfit.id}>
                      <div className="saved-outfit-heading"><div><p className="wardrobe-kicker">{outfit.occasion || 'Your outfit'}</p><h3>{outfit.name}</h3></div><span>{outfit.score}%</span></div>
                      <OutfitPieces items={pieces} compact />
                      <p className="saved-outfit-date">Saved {timeLabel(outfit.createdAt)}</p>
                      <div className="saved-outfit-actions">
                        <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={() => setAsWorn(outfit)}>Wear This Outfit</button>
                        <button type="button" className="wardrobe-button wardrobe-button-outline" onClick={() => setDetailOutfit({ ...outfit, pieces })}>View Details</button>
                        <button type="button" className="saved-remove-button" aria-label={`Remove ${outfit.name} from saved outfits`} onClick={() => handleRemoveOutfit(outfit)}><WardrobeIcon name="trash" size={15} /></button>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="stylist-empty-state saved-empty-state">
                <div className="empty-wardrobe-mark"><WardrobeIcon name="calendar" size={32} /></div>
                <h3>No outfits saved just yet.</h3>
                <p>When your stylist finds a look you love, save it here to wear again.</p>
                <button
                  type="button"
                  className="wardrobe-button wardrobe-button-dark"
                  onClick={() => {
                    if (onNavigate) onNavigate('/outfit-planner')
                    else window.location.assign('/outfit-planner')
                  }}
                >
                  Explore the Outfit Stylist <WardrobeIcon name="arrow" size={15} />
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="wardrobe-footer">
        <span>Closetly Plus</span>
        <span>Your wardrobe stays on this browser profile.</span>
        <a
          href="/"
          onClick={(event) => {
            if (!onNavigate) return
            event.preventDefault()
            onNavigate('/')
          }}
        >
          Return home ↑
        </a>
      </footer>

      {editorState && (
        <ClothingEditor
          key={editorState.item?.id || 'new-clothing-item'}
          userId={profileId}
          item={editorState.item}
          onClose={() => setEditorState(null)}
          onSave={handleSaveItem}
          onSaveBatch={handleSaveBatchItems}
        />
      )}
      {detailItem && (
        <ItemDetails
          key={detailItem.id}
          userId={profileId}
          item={detailItem}
          onClose={() => setDetailItem(null)}
          onEdit={(item) => { setDetailItem(null); openEditor(item) }}
        />
      )}
      {detailOutfit && (
        <div className="wardrobe-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailOutfit(null) }}>
          <section className="wardrobe-modal outfit-details-modal" role="dialog" aria-modal="true" aria-labelledby="outfit-details-heading">
            <div className="wardrobe-modal-heading"><div><p className="wardrobe-kicker">Your own wardrobe pieces</p><h2 id="outfit-details-heading">{detailOutfit.name}</h2></div><button type="button" className="wardrobe-icon-button" aria-label="Close outfit details" onClick={() => setDetailOutfit(null)}><WardrobeIcon name="close" /></button></div>
            <p className="outfit-details-summary">{detailOutfit.score}% compatibility · {detailOutfit.occasion || 'Any occasion'}</p>
            <OutfitPieces items={detailOutfit.pieces || detailOutfit.itemIds.map((id) => itemById.get(id)).filter(Boolean)} />
            {detailOutfit.explanation && <p className="best-outfit-explanation">{detailOutfit.explanation}</p>}
            <ul className="recommendation-reasons">{(detailOutfit.reasons || []).map((reason) => <li key={reason}>{reason}</li>)}</ul>
            <div className="editor-form-actions">
              <button type="button" className="wardrobe-button wardrobe-button-text" onClick={() => setDetailOutfit(null)}>Close</button>
              <button type="button" className="wardrobe-button wardrobe-button-dark" onClick={() => { setAsWorn(detailOutfit); setDetailOutfit(null) }}>Wear This Outfit</button>
            </div>
          </section>
        </div>
      )}
      {deleteCandidate && (
        <div className="wardrobe-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteCandidate(null) }}>
          <section className="wardrobe-modal delete-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-item-heading">
            <div className="wardrobe-modal-heading"><div><p className="wardrobe-kicker">A thoughtful edit</p><h2 id="delete-item-heading">Remove this piece?</h2></div><button type="button" className="wardrobe-icon-button" aria-label="Close confirmation" onClick={() => setDeleteCandidate(null)}><WardrobeIcon name="close" /></button></div>
            <p><strong>{deleteCandidate.name}</strong> and its uploaded photos will be removed from your wardrobe. Saved outfits that use this piece will also be removed.</p>
            <div className="editor-form-actions"><button type="button" className="wardrobe-button wardrobe-button-text" onClick={() => setDeleteCandidate(null)}>Keep Item</button><button type="button" className="wardrobe-button wardrobe-button-danger" onClick={confirmDelete} disabled={Boolean(busyItemId)}>{busyItemId ? 'Removing…' : 'Remove Item'}</button></div>
          </section>
        </div>
      )}
    </div>
  )
}

export default WardrobePage
