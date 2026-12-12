import { createApp } from '../server/app.js'
import { createStore } from '../server/db.js'
import {
  analyzeImages,
  DEFAULT_GEMINI_MODEL,
  recommendCompleteLookWithVision,
  selectBestOutfitWithVision,
} from '../server/gemini.js'

let cachedApp = null
let cachedStore = null
let cachedUri = ''

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(payload))
}

function isLocalhostMongoUri(uri) {
  return /^mongodb(?:\+srv)?:\/\/(?:[^@/]+@)?(?:localhost|127\.0\.0\.1|\[::1\]|::1)(?::\d+)?(?:[/?]|$)/i.test(String(uri || '').trim())
}

function describeMongoFailure(error) {
  const rawMessage = String(error?.message || '')
  const lower = rawMessage.toLowerCase()
  if (lower.includes('authentication failed') || lower.includes('bad auth') || error?.code === 8000 || error?.code === 18) {
    return 'MongoDB authentication failed. Verify the username and URL-encoded password in MONGODB_URI.'
  }
  if (lower.includes('enotfound') || lower.includes('querysrv')) {
    return 'MongoDB host could not be resolved. Check the cluster hostname in MONGODB_URI.'
  }
  if (lower.includes('econnrefused') || lower.includes('timed out') || lower.includes('server selection')) {
    return 'Could not reach MongoDB from Vercel. Verify MONGODB_URI and allow 0.0.0.0/0 in MongoDB Atlas Network Access.'
  }
  return 'Database connection failed. Verify MONGODB_URI in Vercel Environment Variables and allow network access from Vercel.'
}

function getAppAndStore() {
  const mongodbUri = process.env.MONGODB_URI || ''
  const geminiApiKey = String(process.env.GEMINI_API_KEY || '').trim()
  const geminiModel = String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL
  if (cachedApp && cachedStore && cachedUri === mongodbUri) {
    return { app: cachedApp, store: cachedStore }
  }

  cachedUri = mongodbUri
  cachedStore = createStore({
    mongodbUri,
    adminEmail: process.env.ADMIN_EMAIL || 'admin@closetlyplus.com',
    adminPassword: process.env.ADMIN_PASSWORD || 'ClosetlyAdmin2026!',
  })
  cachedStore.ready.catch(() => {})

  cachedApp = createApp({
    apiKey: geminiApiKey,
    model: geminiModel,
    visionAnalyzer: analyzeImages,
    visionSelector: selectBestOutfitWithVision,
    completeLookRecommender: recommendCompleteLookWithVision,
    store: cachedStore,
  })

  return { app: cachedApp, store: cachedStore }
}

export async function closeCachedStore() {
  if (!cachedStore) return
  const storeToClose = cachedStore
  cachedStore = null
  cachedApp = null
  cachedUri = ''
  await storeToClose.close().catch(() => {})
}

export default async function handler(request, response) {
  if (request.url && !request.url.startsWith('/api')) {
    request.url = request.url.startsWith('/') ? `/api${request.url}` : `/api/${request.url}`
  }

  const isHealthCheck = (request.url || '').split('?')[0] === '/api/health'
  const mongodbUri = String(process.env.MONGODB_URI || '').trim()

  if (!mongodbUri) {
    if (isHealthCheck) {
      sendJson(response, 200, {
        status: 'ok',
        visionConfigured: Boolean(process.env.GEMINI_API_KEY),
        model: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
        databaseConfigured: false,
      })
      return
    }
    sendJson(response, 503, {
      error: 'Database is not configured on this deployment. Add MONGODB_URI (for example, a MongoDB Atlas connection string) in Vercel Environment Variables and redeploy.',
      code: 'DATABASE_NOT_CONFIGURED',
    })
    return
  }

  if (process.env.VERCEL && isLocalhostMongoUri(mongodbUri) && !isHealthCheck) {
    sendJson(response, 503, {
      error: 'Vercel cannot connect to mongodb://localhost:27017/. Set MONGODB_URI in Vercel Environment Variables to a cloud MongoDB URI (such as MongoDB Atlas) and redeploy.',
      code: 'DATABASE_LOCALHOST_UNREACHABLE',
    })
    return
  }

  const { app, store } = getAppAndStore()

  if (!isHealthCheck) {
    try {
      await store.ready
    } catch (error) {
      console.error('MongoDB connection failed in Vercel handler:', error?.message || error)
      await closeCachedStore()
      sendJson(response, 503, {
        error: describeMongoFailure(error),
        code: 'DATABASE_UNAVAILABLE',
      })
      return
    }
  }

  return app(request, response)
}
