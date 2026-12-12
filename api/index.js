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

function getAppAndStore() {
  const mongodbUri = process.env.MONGODB_URI || ''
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
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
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
  await storeToClose.close()
}

export default async function handler(request, response) {
  if (request.url && !request.url.startsWith('/api')) {
    request.url = request.url.startsWith('/') ? `/api${request.url}` : `/api/${request.url}`
  }

  const isHealthCheck = (request.url || '').split('?')[0] === '/api/health'

  if (!process.env.MONGODB_URI) {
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

  const { app, store } = getAppAndStore()

  if (!isHealthCheck) {
    try {
      await store.ready
    } catch (error) {
      console.error('MongoDB connection failed in Vercel handler:', error?.message || error)
      sendJson(response, 503, {
        error: 'Database connection failed. Verify MONGODB_URI in Vercel Environment Variables and allow network access from Vercel.',
        code: 'DATABASE_UNAVAILABLE',
      })
      return
    }
  }

  return app(request, response)
}
