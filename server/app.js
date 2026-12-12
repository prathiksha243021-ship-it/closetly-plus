import express from 'express'
import rateLimit from 'express-rate-limit'
import helmet from 'helmet'
import multer from 'multer'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { allowedGendersForUser, createStore } from './db.js'
import { classifyVisionError, DEFAULT_GEMINI_MODEL, sanitizeLogMessage } from './gemini.js'
import { detectImageMimeType, isSupportedImageUpload } from './imageValidation.js'

const IMAGE_LIMIT_BYTES = 5 * 1024 * 1024
const MAX_IMAGES_PER_REQUEST = 5
const MAX_IMAGE_BATCH_BYTES = IMAGE_LIMIT_BYTES * MAX_IMAGES_PER_REQUEST
const MAX_COMPARE_IMAGES = 24
const MAX_COMPARE_BATCH_BYTES = 40 * 1024 * 1024
const SESSION_COOKIE_NAME = 'closetly_session'
const USER_SESSION_COOKIE_NAME = 'closetly_user_session'
const ADMIN_SESSION_COOKIE_NAME = 'closetly_admin_session'
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60
const PRODUCT_CATEGORIES = [
  'Dresses',
  'Shirts',
  'Long Tops',
  'Crop Tops',
  'Jeans',
  'Short Skirts',
  'Long Skirts',
  'Shoes',
  'Sandals',
  'Necklaces',
  'Bracelets',
  'Tops',
  'Bottoms',
  'T-shirts',
  'Pants',
  'Outerwear',
  'Jackets',
  'Bags',
  'Earrings',
  'Watches',
  'Belts',
  'Accessories',
]
const PRODUCT_GENDERS = ['Women', 'Men', 'Unisex']
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const frontendBuildPath = path.resolve(__dirname, '../dist')

function createImageUpload({ maxFiles, maxFields, maxFieldSize }) {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: IMAGE_LIMIT_BYTES,
      files: maxFiles,
      fields: maxFields,
      fieldSize: maxFieldSize,
    },
    fileFilter: (_request, file, callback) => {
      if (!isSupportedImageUpload(file)) {
        callback(new Error('Choose JPG, PNG, or WEBP clothing photos.'))
        return
      }
      callback(null, true)
    },
  })
}

const upload = createImageUpload({
  maxFiles: MAX_IMAGES_PER_REQUEST,
  maxFields: MAX_IMAGES_PER_REQUEST,
  maxFieldSize: 128,
})

const compareUpload = createImageUpload({
  maxFiles: MAX_COMPARE_IMAGES,
  maxFields: 8,
  maxFieldSize: 64 * 1024,
})

const productImageUpload = createImageUpload({
  maxFiles: 1,
  maxFields: 16,
  maxFieldSize: 16 * 1024,
})

const USER_GENDERS = ['Women', 'Men', 'Prefer not to say']

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name (at least 2 characters).').max(80),
  email: z.string().trim().email('Enter a valid email address.').max(120),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  gender: z.enum(USER_GENDERS).optional().default('Prefer not to say'),
})

const adminRegisterSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name (at least 2 characters).').max(80),
  email: z.string().trim().email('Enter a valid email address.').max(120),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
})

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(120),
  portalRole: z.enum(['user', 'admin']).optional().default('user'),
})

const resetPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(120),
  code: z.string().trim().min(4, 'Enter the verification reset code.').max(32),
  newPassword: z.string().min(6, 'New password must be at least 6 characters.').max(128),
  portalRole: z.enum(['user', 'admin']).optional().default('user'),
})

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  gender: z.enum(USER_GENDERS),
  phone: z.string().trim().max(25, 'Phone number is too long.').refine(
    (val) => !val || /^[+\d\s\-()]{6,25}$/.test(val),
    'Enter a valid phone number (6-25 digits/characters).',
  ).optional(),
  dateOfBirth: z.string().trim().refine(
    (val) => {
      if (!val) return true
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false
      const parsedDate = Date.parse(`${val}T00:00:00Z`)
      return !Number.isNaN(parsedDate) && parsedDate <= Date.now()
    },
    'Enter a valid date of birth (not in the future).',
  ).optional(),
})

const addressSchema = z.object({
  label: z.string().trim().min(1, 'Enter an address label (e.g. Home or Work).').max(30).optional().default('Home'),
  fullName: z.string().trim().min(2, 'Enter the recipient full name.').max(100),
  phone: z.string().trim().min(6, 'Enter a valid recipient phone number.').max(25).refine(
    (val) => /^[+\d\s\-()]{6,25}$/.test(val),
    'Enter a valid phone number.',
  ),
  street: z.string().trim().min(4, 'Enter the street / building address.').max(200),
  city: z.string().trim().min(2, 'Enter the city.').max(80),
  state: z.string().trim().min(2, 'Enter the state.').max(80),
  postalCode: z.string().trim().min(3, 'Enter the postal / PIN code.').max(20),
  country: z.string().trim().min(2, 'Enter the country.').max(80).optional().default('India'),
  isDefault: z.boolean().optional().default(false),
})

const contactMessageSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(80),
  email: z.string().trim().email('Enter a valid email address.').max(120),
  subject: z.string().trim().min(2, 'Enter a subject.').max(120),
  message: z.string().trim().min(10, 'Message must be at least 10 characters.').max(2000),
})

const contactInfoSchema = z.object({
  email: z.string().trim().email('Enter a valid contact email.').max(120),
  phone: z.string().trim().max(50).optional().default(''),
  address: z.string().trim().max(240).optional().default(''),
})

const orderStatusSchema = z.object({
  status: z.enum(['Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']),
})

const userRoleSchema = z.object({
  role: z.enum(['user', 'admin']),
})

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(120),
  password: z.string().min(1, 'Enter your password.').max(128),
})

const cartAddSchema = z.object({
  productId: z.string().trim().min(1),
  size: z.string().trim().min(1, 'Select a size.').max(30),
  quantity: z.coerce.number().int().min(1).max(20).optional().default(1),
})

const cartUpdateSchema = z.object({
  quantity: z.coerce.number().int().min(0).max(50),
})

const orderCreateSchema = z.object({
  shippingName: z.string().trim().min(2, 'Enter the recipient name.').max(100),
  shippingAddress: z.string().trim().min(5, 'Enter a complete delivery address.').max(300),
})

const wishlistAddSchema = z.object({
  productId: z.string().trim().min(1),
})

const compareItemSchema = z.object({
  id: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(60),
  category: z.enum(['Tops', 'Bottoms']),
  colour: z.string().trim().max(80).optional().default(''),
  pattern: z.string().trim().max(80).optional().default(''),
  design: z.string().trim().max(240).optional().default(''),
  style: z.string().trim().max(80).optional().default(''),
  visualDescription: z.string().trim().max(600).optional().default(''),
})

function readPhotoIds(value) {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value) && value.every((id) => typeof id === 'string')) return value
  return []
}

function uploadErrorStatus(error) {
  if (error instanceof multer.MulterError) {
    return error.code === 'LIMIT_FILE_SIZE' || error.code === 'LIMIT_FILE_COUNT' ? 413 : 400
  }
  return 400
}

function validateImageSignatures(files, response) {
  for (const file of files) {
    const detectedMimeType = detectImageMimeType(file.buffer)
    if (!detectedMimeType || !isSupportedImageUpload(file)) {
      response.status(400).json({ error: 'A photo was not a valid JPG, PNG, or WEBP image.' })
      return false
    }
    file.detectedMimeType = detectedMimeType
  }
  return true
}

function respondWithVisionError(response, error) {
  const classified = classifyVisionError(error)
  console.error('Vision analysis request failed:', {
    name: error?.name || 'UnknownError',
    code: classified.code,
    providerStatus: classified.providerStatus,
    detail: sanitizeLogMessage(error?.message),
  })
  if (classified.retryAfterSeconds) {
    response.set('Retry-After', String(classified.retryAfterSeconds))
  }
  response.status(classified.httpStatus).json({
    error: classified.clientMessage,
    code: classified.code,
    ...(classified.retryAfterSeconds ? { retryAfterSeconds: classified.retryAfterSeconds } : {}),
  })
}

export function createApp({ apiKey = '', model = DEFAULT_GEMINI_MODEL, visionAnalyzer, visionSelector, completeLookRecommender, store } = {}) {
  const app = express()
  const activeModel = model || DEFAULT_GEMINI_MODEL
  const activeStore = store || createStore({
    dbName: `closetly_test_${crypto.randomUUID().replace(/-/g, '')}`,
    uploadsDir: path.join(os.tmpdir(), 'closetly-test-uploads'),
    seedInitialProducts: false,
  })

  app.locals.store = activeStore

  const parseCookies = (cookieHeader = '') => {
    const cookies = {}
    for (const part of String(cookieHeader).split(';')) {
      const idx = part.indexOf('=')
      if (idx === -1) continue
      const key = part.slice(0, idx).trim()
      const val = part.slice(idx + 1).trim()
      if (key) cookies[key] = decodeURIComponent(val)
    }
    return cookies
  }

  const setSessionCookie = (response, cookieName, token) => {
    response.append(
      'Set-Cookie',
      `${cookieName}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    )
  }

  const clearSessionCookie = (response, cookieName) => {
    response.append(
      'Set-Cookie',
      `${cookieName}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`,
    )
  }

  const requireAuth = (request, response, next) => {
    if (!request.userSession || request.userSession.role !== 'user') {
      response.status(401).json({ error: 'Please sign in with a customer account to continue.', code: 'UNAUTHORIZED' })
      return
    }
    next()
  }

  const requireAdmin = (request, response, next) => {
    if (!request.adminSession) {
      if (request.userSession) {
        response.status(403).json({ error: 'Administrator access is required for this action.', code: 'FORBIDDEN' })
        return
      }
      response.status(401).json({ error: 'Please sign in with an administrator account.', code: 'UNAUTHORIZED' })
      return
    }
    if (request.adminSession.role !== 'admin') {
      response.status(403).json({ error: 'Administrator access is required for this action.', code: 'FORBIDDEN' })
      return
    }
    next()
  }

  const handleStoreError = (response, error) => {
    const status = Number(error?.status) || 500
    if (status >= 500) {
      console.error('Store error:', error?.message || error)
      response.status(500).json({ error: 'The request could not be completed. Please try again.' })
      return
    }
    response.status(status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) })
  }

  const extensionFromMime = (mimeType) => {
    if (mimeType === 'image/png') return 'png'
    if (mimeType === 'image/webp') return 'webp'
    return 'jpg'
  }

  const saveProductImageFile = (file) => {
    const ext = extensionFromMime(file.detectedMimeType)
    const fileName = `${crypto.randomUUID()}.${ext}`
    fs.mkdirSync(activeStore.uploadsDir, { recursive: true })
    fs.writeFileSync(path.join(activeStore.uploadsDir, fileName), file.buffer)
    return `/uploads/${fileName}`
  }

  const removeLocalUploadIfOwned = (imageUrl) => {
    if (!imageUrl || !String(imageUrl).startsWith('/uploads/')) return
    const fileName = path.basename(String(imageUrl))
    const targetPath = path.join(activeStore.uploadsDir, fileName)
    try {
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath)
    } catch {
      // ignore cleanup failures
    }
  }

  const parseSizesInput = (rawSizes) => {
    if (Array.isArray(rawSizes)) {
      return rawSizes.map((s) => String(s).trim()).filter(Boolean)
    }
    const text = String(rawSizes || '').trim()
    if (!text) return []
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text)
        if (Array.isArray(parsed)) return parsed.map((s) => String(s).trim()).filter(Boolean)
      } catch {
        // fall through to comma split
      }
    }
    return text.split(',').map((s) => s.trim()).filter(Boolean)
  }

  const parseBooleanInput = (value, fallback = true) => {
    if (typeof value === 'boolean') return value
    if (value === undefined || value === null || value === '') return fallback
    const lower = String(value).trim().toLowerCase()
    if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'on') return true
    if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') return false
    return fallback
  }

  const isValidImageUrl = (value) => {
    const trimmed = String(value || '').trim()
    return trimmed.startsWith('/uploads/') || trimmed.startsWith('/catalog/') || /^https?:\/\/.+/i.test(trimmed)
  }

  const validateProductFields = (body) => {
    const sizes = parseSizesInput(body?.sizes)
    const schema = z.object({
      name: z.string().trim().min(2, 'Product name must be at least 2 characters.').max(100),
      description: z.string().trim().min(5, 'Enter a brief product description.').max(1000),
      price: z.coerce.number().positive('Price must be greater than zero.').max(100000),
      gender: z.enum(PRODUCT_GENDERS, { errorMap: () => ({ message: 'Select a valid gender (Women, Men, or Unisex).' }) }),
      category: z.enum(PRODUCT_CATEGORIES, { errorMap: () => ({ message: 'Select a valid product category.' }) }),
      stock: z.coerce.number().int('Stock must be a whole number.').min(0, 'Stock cannot be negative.').max(100000),
    })
    const parsed = schema.safeParse({
      name: body?.name,
      description: body?.description,
      price: body?.price,
      gender: body?.gender || 'Women',
      category: body?.category,
      stock: body?.stock,
    })
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Invalid product details.' }
    }
    if (!sizes.length) {
      return { error: 'Add at least one available size (for example S, M, L).' }
    }
    return {
      data: {
        ...parsed.data,
        price: Number(parsed.data.price.toFixed(2)),
        sizes: [...new Set(sizes)].slice(0, 15),
        isAvailable: parseBooleanInput(body?.isAvailable, true),
      },
    }
  }

  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https:'],
        fontSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
      },
    },
  }))
  app.use((request, _response, next) => {
    if (request.readableEnded && request.body !== undefined) {
      request._body = true
    }
    next()
  })
  app.use(express.json({ limit: '1mb' }))
  app.use(async (request, _response, next) => {
    const cookies = parseCookies(request.headers.cookie)
    const userCookieToken = cookies[USER_SESSION_COOKIE_NAME] || ''
    const adminCookieToken = cookies[ADMIN_SESSION_COOKIE_NAME] || ''
    const legacyToken = cookies[SESSION_COOKIE_NAME] || ''

    const userFromCookie = userCookieToken ? await activeStore.getUserBySessionToken(userCookieToken) : null
    const adminFromCookie = adminCookieToken ? await activeStore.getUserBySessionToken(adminCookieToken) : null
    const legacyAccount = (!userFromCookie || !adminFromCookie) && legacyToken
      ? await activeStore.getUserBySessionToken(legacyToken)
      : null

    request.userSessionToken = userFromCookie?.role === 'user'
      ? userCookieToken
      : (legacyAccount?.role === 'user' ? legacyToken : '')
    request.userSession = userFromCookie?.role === 'user'
      ? userFromCookie
      : (legacyAccount?.role === 'user' ? legacyAccount : null)

    request.adminSessionToken = adminFromCookie?.role === 'admin'
      ? adminCookieToken
      : (legacyAccount?.role === 'admin' ? legacyToken : '')
    request.adminSession = adminFromCookie?.role === 'admin'
      ? adminFromCookie
      : (legacyAccount?.role === 'admin' ? legacyAccount : null)

    request.sessionToken = request.userSessionToken
    request.user = request.userSession
    request.admin = request.adminSession
    next()
  })
  app.use('/uploads', express.static(activeStore.uploadsDir))

  const analysisLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many photo-analysis requests. Please wait a few minutes and try again.' },
  })

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait a few minutes and try again.' },
  })

  app.get('/api/health', async (_request, response) => {
    response.json({ status: 'ok', visionConfigured: Boolean(apiKey), model: activeModel })
  })

  app.get('/api/auth/me', async (request, response) => {
    response.json({
      user: request.userSession || null,
      admin: request.adminSession || null,
    })
  })

  app.post('/api/auth/register', authLimiter, async (request, response) => {
    const parsed = registerSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration details.' })
      return
    }
    try {
      const user = await activeStore.registerUser(parsed.data)
      response.status(201).json({
        message: 'Account created successfully. Please sign in.',
        user,
      })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/auth/login', authLimiter, async (request, response) => {
    const parsed = loginSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter your email and password.' })
      return
    }
    try {
      const user = await activeStore.authenticateUser(parsed.data)
      if (user.role === 'admin') {
        response.status(403).json({ error: 'Use the separate Admin Sign In portal to access administrator accounts.' })
        return
      }
      const session = await activeStore.createSession(user.id)
      setSessionCookie(response, USER_SESSION_COOKIE_NAME, session.token)
      response.json({ user })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/auth/admin/register', authLimiter, async (request, response) => {
    const parsed = adminRegisterSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid administrator registration details.' })
      return
    }
    try {
      const adminUser = await activeStore.registerAdmin(parsed.data)
      response.status(201).json({
        message: 'Admin account created successfully. Please sign in.',
        user: adminUser,
      })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/auth/admin/login', authLimiter, async (request, response) => {
    const parsed = loginSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter your administrator email and password.' })
      return
    }
    try {
      const adminUser = await activeStore.authenticateUser(parsed.data)
      if (adminUser.role !== 'admin') {
        response.status(403).json({
          error: 'This account does not have administrator permissions (it is a standard User account). Use Admin Sign Up with a separate email, or sign in via User Sign In.',
        })
        return
      }
      const session = await activeStore.createSession(adminUser.id)
      setSessionCookie(response, ADMIN_SESSION_COOKIE_NAME, session.token)
      response.json({ user: adminUser })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/auth/logout', async (request, response) => {
    const rawScope = String(request.body?.scope || request.query?.scope || 'all').trim().toLowerCase()
    const scope = rawScope === 'user' || rawScope === 'admin' ? rawScope : 'all'
    if (scope === 'user' || scope === 'all') {
      if (request.userSessionToken) await activeStore.deleteSession(request.userSessionToken)
      clearSessionCookie(response, USER_SESSION_COOKIE_NAME)
    }
    if (scope === 'admin' || scope === 'all') {
      if (request.adminSessionToken) await activeStore.deleteSession(request.adminSessionToken)
      clearSessionCookie(response, ADMIN_SESSION_COOKIE_NAME)
    }
    if (scope === 'all') {
      clearSessionCookie(response, SESSION_COOKIE_NAME)
    }
    response.json({ ok: true })
  })

  app.post('/api/auth/admin/logout', async (request, response) => {
    if (request.adminSessionToken) await activeStore.deleteSession(request.adminSessionToken)
    clearSessionCookie(response, ADMIN_SESSION_COOKIE_NAME)
    response.json({ ok: true })
  })

  app.post('/api/auth/forgot-password', authLimiter, async (request, response) => {
    const parsed = forgotPasswordSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid email address.' })
      return
    }
    try {
      const result = await activeStore.requestPasswordReset(parsed.data)
      response.json({
        ok: true,
        message: 'Verification reset code generated. Enter the code below with your new password.',
        expiresAt: result.expiresAt,
        ...(process.env.SMTP_HOST ? {} : { resetCode: result.resetCode }),
      })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/auth/reset-password', authLimiter, async (request, response) => {
    const parsed = resetPasswordSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter your reset code and new password.' })
      return
    }
    try {
      await activeStore.resetPassword(parsed.data)
      response.json({
        ok: true,
        message: 'Password updated successfully. Please sign in with your new password.',
      })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.patch('/api/profile', requireAuth, async (request, response) => {
    const parsed = profileUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile details.' })
      return
    }
    try {
      const user = await activeStore.updateUserProfile(request.user.id, parsed.data)
      response.json({ user })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/profile/avatar', requireAuth, async (request, response) => {
    productImageUpload.single('avatar')(request, response, async (uploadError) => {
      if (uploadError) {
        response.status(uploadErrorStatus(uploadError)).json({ error: uploadError.message })
        return
      }
      if (!request.file) {
        response.status(400).json({ error: 'Choose a JPG, PNG, or WEBP profile photo.' })
        return
      }
      if (!validateImageSignatures([request.file], response)) return
      try {
        const avatarUrl = saveProductImageFile(request.file)
        const { user, previousAvatarUrl } = await activeStore.updateUserAvatar(request.user.id, avatarUrl)
        if (previousAvatarUrl && previousAvatarUrl !== avatarUrl) {
          removeLocalUploadIfOwned(previousAvatarUrl)
        }
        response.json({ user })
      } catch (error) {
        handleStoreError(response, error)
      }
    })
  })

  app.delete('/api/profile/avatar', requireAuth, async (request, response) => {
    try {
      const { user, previousAvatarUrl } = await activeStore.updateUserAvatar(request.user.id, '')
      if (previousAvatarUrl) removeLocalUploadIfOwned(previousAvatarUrl)
      response.json({ user })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/addresses', requireAuth, async (request, response) => {
    try {
      response.json({ addresses: await activeStore.listAddresses(request.user.id) })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/addresses', requireAuth, async (request, response) => {
    const parsed = addressSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Complete all address fields.' })
      return
    }
    try {
      const result = await activeStore.createAddress(request.user.id, parsed.data)
      response.status(201).json(result)
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.put('/api/addresses/:id', requireAuth, async (request, response) => {
    const parsed = addressSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Complete all address fields.' })
      return
    }
    try {
      const result = await activeStore.updateAddress(request.user.id, request.params.id, parsed.data)
      response.json(result)
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.patch('/api/addresses/:id/default', requireAuth, async (request, response) => {
    try {
      const addresses = await activeStore.setDefaultAddress(request.user.id, request.params.id)
      response.json({ addresses })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.delete('/api/addresses/:id', requireAuth, async (request, response) => {
    try {
      const addresses = await activeStore.deleteAddress(request.user.id, request.params.id)
      response.json({ deletedId: request.params.id, addresses })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/contact', async (_request, response) => {
    try {
      response.json({ contactInfo: await activeStore.getContactInfo() })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/contact', authLimiter, async (request, response) => {
    const parsed = contactMessageSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Complete all contact form fields.' })
      return
    }
    try {
      const saved = await activeStore.createContactMessage(parsed.data)
      response.status(201).json({ ok: true, id: saved.id })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/products', async (request, response) => {
    const includeUnavailable = request.adminSession?.role === 'admin' && request.query?.includeUnavailable === '1'
    const category = String(request.query?.category || '').trim()
    const gender = String(request.query?.gender || '').trim()
    const search = String(request.query?.search || '').trim()
    const sort = String(request.query?.sort || 'newest').trim()
    const allowedGenders = request.userSession?.role === 'user' ? allowedGendersForUser(request.userSession.gender) : null
    try {
      const products = await activeStore.listProducts({ includeUnavailable, category, gender, allowedGenders, search, sort })
      response.json({ products, categories: PRODUCT_CATEGORIES, genders: PRODUCT_GENDERS })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/products/:id', async (request, response) => {
    try {
      const product = await activeStore.getProduct(request.params.id)
      if (!product || (!product.isAvailable && request.adminSession?.role !== 'admin')) {
        response.status(404).json({ error: 'Product not found.' })
        return
      }
      response.json({ product })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/admin/products', requireAdmin, async (request, response) => {
    productImageUpload.single('image')(request, response, async (uploadError) => {
      if (uploadError) {
        response.status(uploadErrorStatus(uploadError)).json({ error: uploadError.message })
        return
      }
      const validated = validateProductFields(request.body)
      if (validated.error) {
        response.status(400).json({ error: validated.error })
        return
      }

      let imageUrl
      if (request.file) {
        if (!validateImageSignatures([request.file], response)) return
        imageUrl = saveProductImageFile(request.file)
      } else if (isValidImageUrl(request.body?.imageUrl)) {
        imageUrl = String(request.body.imageUrl).trim()
      } else {
        response.status(400).json({ error: 'Upload a JPG, PNG, or WEBP product image.' })
        return
      }

      try {
        const product = await activeStore.createProduct({ ...validated.data, imageUrl })
        response.status(201).json({ product })
      } catch (error) {
        handleStoreError(response, error)
      }
    })
  })

  app.put('/api/admin/products/:id', requireAdmin, async (request, response) => {
    productImageUpload.single('image')(request, response, async (uploadError) => {
      if (uploadError) {
        response.status(uploadErrorStatus(uploadError)).json({ error: uploadError.message })
        return
      }
      const existing = await activeStore.getProduct(request.params.id)
      if (!existing) {
        response.status(404).json({ error: 'Product not found.' })
        return
      }

      const validated = validateProductFields(request.body)
      if (validated.error) {
        response.status(400).json({ error: validated.error })
        return
      }

      let imageUrl = existing.imageUrl
      let replacedOldLocalImage = false
      if (request.file) {
        if (!validateImageSignatures([request.file], response)) return
        imageUrl = saveProductImageFile(request.file)
        replacedOldLocalImage = existing.imageUrl !== imageUrl
      } else if (request.body?.imageUrl && isValidImageUrl(request.body.imageUrl)) {
        imageUrl = String(request.body.imageUrl).trim()
      }

      try {
        const product = await activeStore.updateProduct(request.params.id, { ...validated.data, imageUrl })
        if (replacedOldLocalImage) removeLocalUploadIfOwned(existing.imageUrl)
        response.json({ product })
      } catch (error) {
        handleStoreError(response, error)
      }
    })
  })

  app.delete('/api/admin/products/:id', requireAdmin, async (request, response) => {
    try {
      const deleted = await activeStore.deleteProduct(request.params.id)
      removeLocalUploadIfOwned(deleted.imageUrl)
      response.json({ deletedId: deleted.id })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/cart', requireAuth, async (request, response) => {
    try {
      response.json(await activeStore.getCart(request.user.id))
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/cart', requireAuth, async (request, response) => {
    const parsed = cartAddSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Select a valid product and size.' })
      return
    }
    try {
      const cart = await activeStore.addToCart(request.user.id, parsed.data)
      response.status(201).json(cart)
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.patch('/api/cart/:itemId', requireAuth, async (request, response) => {
    const parsed = cartUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid quantity.' })
      return
    }
    try {
      const cart = await activeStore.updateCartItem(request.user.id, request.params.itemId, parsed.data.quantity)
      response.json(cart)
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.delete('/api/cart/:itemId', requireAuth, async (request, response) => {
    try {
      const cart = await activeStore.removeCartItem(request.user.id, request.params.itemId)
      response.json(cart)
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/wishlist', requireAuth, async (request, response) => {
    try {
      const items = await activeStore.getWishlist(request.user.id)
      response.json({ items })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/wishlist', requireAuth, async (request, response) => {
    const parsed = wishlistAddSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Select a valid product.' })
      return
    }
    try {
      const items = await activeStore.addToWishlist(request.user.id, parsed.data.productId)
      response.status(201).json({ items })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.delete('/api/wishlist/:productId', requireAuth, async (request, response) => {
    try {
      const items = await activeStore.removeFromWishlist(request.user.id, request.params.productId)
      response.json({ items })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/orders', requireAuth, async (request, response) => {
    try {
      const orders = await activeStore.listOrders(request.user.id)
      response.json({ orders })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/orders', requireAuth, async (request, response) => {
    const parsed = orderCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter your shipping details.' })
      return
    }
    try {
      const order = await activeStore.createOrder(request.user.id, parsed.data)
      response.status(201).json({ order })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/orders/:id/cancel', requireAuth, async (request, response) => {
    try {
      const order = await activeStore.cancelOrder(request.user.id, request.params.id)
      response.json({ order })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.post('/api/orders/:id/reorder', requireAuth, async (request, response) => {
    try {
      const result = await activeStore.reorderOrder(request.user.id, request.params.id)
      response.json(result)
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/admin/orders', requireAdmin, async (_request, response) => {
    try {
      response.json({ orders: await activeStore.listAllOrders() })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.patch('/api/admin/orders/:id', requireAdmin, async (request, response) => {
    const parsed = orderStatusSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Select a valid order status.' })
      return
    }
    try {
      const order = await activeStore.updateOrderStatus(request.params.id, parsed.data.status)
      response.json({ order })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.put('/api/admin/contact', requireAdmin, async (request, response) => {
    const parsed = contactInfoSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter valid contact details.' })
      return
    }
    try {
      const contactInfo = await activeStore.updateContactInfo(parsed.data)
      response.json({ contactInfo })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.get('/api/admin/users', requireAdmin, async (_request, response) => {
    try {
      response.json({ users: await activeStore.listUsers() })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  app.patch('/api/admin/users/:id/role', requireAdmin, async (request, response) => {
    const parsed = userRoleSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Select a valid account role (user or admin).' })
      return
    }
    try {
      const updated = await activeStore.setUserRoleById(request.params.id, parsed.data.role, request.adminSession.id)
      response.json({
        user: updated,
        message: `${updated.email} role updated to ${updated.role}.`,
      })
    } catch (error) {
      handleStoreError(response, error)
    }
  })

  const visionNotConfiguredMessage = (feature = 'Photo recognition') => (
    process.env.VERCEL
      ? `${feature} is not configured. Add GEMINI_API_KEY in Vercel Project Settings -> Environment Variables and redeploy.`
      : `${feature} is not configured. Add GEMINI_API_KEY to the backend .env file and restart Closetly Plus.`
  )

  app.post('/api/vision/analyze', requireAuth, analysisLimiter, async (request, response) => {
    if (!apiKey || typeof visionAnalyzer !== 'function') {
      response.status(503).json({
        error: visionNotConfiguredMessage('Photo recognition'),
        code: 'VISION_NOT_CONFIGURED',
      })
      return
    }

    upload.array('images', MAX_IMAGES_PER_REQUEST)(request, response, async (uploadError) => {
      if (uploadError) {
        response.status(uploadErrorStatus(uploadError)).json({ error: uploadError.message })
        return
      }

      const files = request.files || []
      const photoIds = readPhotoIds(request.body?.photoIds)
      const batchBytes = files.reduce((total, file) => total + file.size, 0)
      if (!files.length || files.length !== photoIds.length || photoIds.some((id) => !id.trim())) {
        response.status(400).json({ error: 'Each clothing photo must have a matching photo identifier.' })
        return
      }
      if (batchBytes > MAX_IMAGE_BATCH_BYTES) {
        response.status(413).json({ error: 'This photo batch is too large. Try a smaller selection.' })
        return
      }

      if (!validateImageSignatures(files, response)) return

      Promise.resolve()
        .then(() => visionAnalyzer({ apiKey, model: activeModel, files, photoIds }))
        .then((items) => response.json({ items, model: activeModel }))
        .catch((error) => respondWithVisionError(response, error))
    })
  })

  app.post('/api/vision/select-best-outfit', requireAuth, analysisLimiter, async (request, response) => {
    if (!apiKey || typeof visionSelector !== 'function') {
      response.status(503).json({
        error: visionNotConfiguredMessage('Visual AI outfit selection'),
        code: 'VISION_NOT_CONFIGURED',
      })
      return
    }

    compareUpload.array('images', MAX_COMPARE_IMAGES)(request, response, async (uploadError) => {
      if (uploadError) {
        response.status(uploadErrorStatus(uploadError)).json({ error: uploadError.message })
        return
      }

      const files = request.files || []
      const batchBytes = files.reduce((total, file) => total + file.size, 0)
      if (batchBytes > MAX_COMPARE_BATCH_BYTES) {
        response.status(413).json({ error: 'This photo batch is too large. Try fewer or smaller photos.' })
        return
      }

      let parsedItems
      try {
        const rawItems = JSON.parse(String(request.body?.items || '[]'))
        const validated = z.array(compareItemSchema).safeParse(rawItems)
        if (!validated.success) {
          response.status(400).json({ error: 'Invalid clothing metadata for outfit comparison.' })
          return
        }
        parsedItems = validated.data
      } catch {
        response.status(400).json({ error: 'Invalid clothing metadata for outfit comparison.' })
        return
      }

      if (!files.length || files.length !== parsedItems.length) {
        response.status(400).json({ error: 'Each clothing photo must have matching item details.' })
        return
      }

      const hasTop = parsedItems.some((item) => item.category === 'Tops')
      const hasPant = parsedItems.some((item) => item.category === 'Bottoms')
      if (!hasTop || !hasPant) {
        response.status(400).json({ error: 'Upload at least one top and one pant to compare outfit combinations.' })
        return
      }

      if (!validateImageSignatures(files, response)) return

      const occasion = String(request.body?.occasion || '').trim().slice(0, 60)
      const season = String(request.body?.season || '').trim().slice(0, 60)

      Promise.resolve()
        .then(() => visionSelector({ apiKey, model: activeModel, files, items: parsedItems, occasion, season }))
        .then((bestOutfit) => response.json(bestOutfit))
        .catch((error) => respondWithVisionError(response, error))
    })
  })

  app.post('/api/vision/complete-look', requireAuth, analysisLimiter, async (request, response) => {
    if (!apiKey || typeof completeLookRecommender !== 'function') {
      response.status(503).json({
        error: visionNotConfiguredMessage('Visual AI Complete Your Look'),
        code: 'VISION_NOT_CONFIGURED',
      })
      return
    }

    compareUpload.array('images', 4)(request, response, async (uploadError) => {
      if (uploadError) {
        response.status(uploadErrorStatus(uploadError)).json({ error: uploadError.message })
        return
      }

      const files = request.files || []
      let outfitPieces
      try {
        const rawPieces = JSON.parse(String(request.body?.outfitPieces || '[]'))
        const validated = z.array(compareItemSchema).min(1).max(4).safeParse(rawPieces)
        if (!validated.success) {
          response.status(400).json({ error: 'Invalid outfit details for Complete Your Look.' })
          return
        }
        outfitPieces = validated.data
      } catch {
        response.status(400).json({ error: 'Invalid outfit details for Complete Your Look.' })
        return
      }

      if (!files.length || files.length !== outfitPieces.length) {
        response.status(400).json({ error: 'Each selected outfit piece must have a matching image.' })
        return
      }
      if (!validateImageSignatures(files, response)) return

      const occasion = String(request.body?.occasion || '').trim().slice(0, 60)
      const season = String(request.body?.season || '').trim().slice(0, 60)
      const allowedGenders = request.userSession?.role === 'user' ? allowedGendersForUser(request.userSession.gender) : null
      const catalogueProducts = await activeStore.listProducts({ includeUnavailable: false, allowedGenders })

      Promise.resolve()
        .then(() => completeLookRecommender({
          apiKey,
          model: activeModel,
          files,
          outfitPieces,
          catalogueProducts,
          occasion,
          season,
        }))
        .then((result) => response.json(result))
        .catch((error) => respondWithVisionError(response, error))
    })
  })

  app.use('/api', async (_request, response) => {
    response.status(404).json({ error: 'API route not found.' })
  })

  app.use('/catalog', express.static(path.resolve(__dirname, '../public/catalog')))
  app.use('/dashboard', express.static(path.resolve(__dirname, '../public/dashboard')))
  app.use(express.static(frontendBuildPath))
  app.get(/^(?!\/(?:api|uploads|catalog|dashboard)\/).*/, (_request, response, next) => {
    response.sendFile(path.join(frontendBuildPath, 'index.html'), (error) => {
      if (error) next(error)
    })
  })

  app.use((error, _request, response, _next) => {
    console.error('Request failed:', error?.name || 'UnknownError')
    response.status(500).json({ error: 'The request could not be completed. Please try again.' })
  })

  return app
}
