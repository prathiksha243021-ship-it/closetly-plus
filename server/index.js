import { config } from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import { createStore } from './db.js'
import { analyzeImages, DEFAULT_GEMINI_MODEL, recommendCompleteLookWithVision, selectBestOutfitWithVision } from './gemini.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
config({ path: path.join(projectRoot, '.env') })

const port = Number(process.env.PORT) || 3001
const mongodbUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/'
const store = createStore({
  mongodbUri,
  adminEmail: process.env.ADMIN_EMAIL || 'admin@closetlyplus.com',
  adminPassword: process.env.ADMIN_PASSWORD || 'ClosetlyAdmin2026!',
})
const app = createApp({
  apiKey: process.env.GEMINI_API_KEY || '',
  model: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
  visionAnalyzer: analyzeImages,
  visionSelector: selectBestOutfitWithVision,
  completeLookRecommender: recommendCompleteLookWithVision,
  store,
})

if (!process.env.GEMINI_API_KEY) {
  console.warn('GEMINI_API_KEY is missing. The photo-analysis endpoint will return HTTP 503 until configured.')
}

try {
  await store.ready
  console.log(`Connected to MongoDB (${mongodbUri} -> db: ${store.dbName})`)
} catch (error) {
  console.error(`Failed to connect to MongoDB (${mongodbUri}):`, error?.message || error)
  process.exit(1)
}

const server = app.listen(port, () => {
  console.log(`Closetly Plus API listening on http://localhost:${port}`)
})

async function shutdown() {
  server.close()
  await store.close()
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
