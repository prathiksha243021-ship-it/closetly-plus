import { GoogleGenAI } from '@google/genai'
import { z } from 'zod'

export const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash'
const FALLBACK_GEMINI_MODELS = ['gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.5-flash']
const modelCooldownUntil = new Map()

export function clearModelCooldowns() {
  modelCooldownUntil.clear()
}

const categoryValues = ['Tops', 'Bottoms', 'Dresses', 'Outerwear', 'Shoes', 'Bags', 'Accessories', 'Unknown']
const patternValues = ['Solid', 'Stripe', 'Check', 'Floral', 'Print', 'Texture', 'Other', 'Unknown']
const styleValues = ['Casual', 'Classic', 'Elegant', 'Minimalist', 'Sporty', 'Bohemian', 'Streetwear', 'Other', 'Unknown']
const seasonValues = ['Spring', 'Summer', 'Autumn', 'Winter', 'All Seasons', 'Unknown']
const occasionValues = ['College', 'Office', 'Casual', 'Party', 'Wedding', 'Date Night', 'Travel', 'Other', 'Unknown']

function buildAnalysisSchema(itemCount) {
  return {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        minItems: itemCount,
        maxItems: itemCount,
        items: {
          type: 'object',
          properties: {
            photoId: { type: 'string' },
            name: { type: 'string' },
            category: { type: 'string', enum: categoryValues },
            subcategory: { type: 'string' },
            colour: { type: 'string' },
            pattern: { type: 'string', enum: patternValues },
            style: { type: 'string', enum: styleValues },
            season: { type: 'string', enum: seasonValues },
            occasion: { type: 'string', enum: occasionValues },
            visualDescription: { type: 'string' },
            design: { type: 'string' },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
          },
          required: [
            'photoId',
            'name',
            'category',
            'subcategory',
            'colour',
            'pattern',
            'style',
            'season',
            'occasion',
            'design',
            'visualDescription',
            'confidence',
          ],
        },
      },
    },
    required: ['items'],
  }
}

function normalizeEnum(values, fallback = 'Unknown') {
  return z.preprocess((value) => {
    if (typeof value !== 'string') return fallback
    const trimmed = value.trim()
    if (!trimmed) return fallback
    const matched = values.find((candidate) => candidate.toLowerCase() === trimmed.toLowerCase())
    return matched || fallback
  }, z.enum(values))
}

const analysisItemSchema = z.object({
  photoId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(100),
  category: normalizeEnum(categoryValues, 'Unknown'),
  subcategory: z.string().trim().max(100),
  colour: z.string().trim().max(80),
  pattern: normalizeEnum(patternValues, 'Unknown'),
  style: normalizeEnum(styleValues, 'Unknown'),
  season: normalizeEnum(seasonValues, 'Unknown'),
  occasion: normalizeEnum(occasionValues, 'Unknown'),
  visualDescription: z.string().trim().max(600),
  design: z.string().trim().max(240).optional().default(''),
  confidence: z.coerce.number().min(0).max(1),
})

function buildBestOutfitSchema() {
  return {
    type: 'object',
    properties: {
      topId: { type: 'string' },
      pantId: { type: 'string' },
      explanation: { type: 'string' },
      colourHarmony: { type: 'string' },
      styleBalance: { type: 'string' },
      compatibilityScore: { type: 'number', minimum: 1, maximum: 100 },
    },
    required: ['topId', 'pantId', 'explanation', 'colourHarmony', 'styleBalance', 'compatibilityScore'],
  }
}

const bestOutfitSelectionSchema = z.object({
  topId: z.string().trim().min(1),
  pantId: z.string().trim().min(1),
  explanation: z.string().trim().min(10).max(600),
  colourHarmony: z.string().trim().min(3).max(200),
  styleBalance: z.string().trim().min(3).max(200),
  compatibilityScore: z.coerce.number().min(1).max(100),
})

function createVisionError(message, code) {
  const error = new Error(message)
  error.code = code
  return error
}

function extractResponseText(response) {
  if (typeof response?.text === 'string' && response.text.trim()) {
    return response.text.trim()
  }
  const parts = response?.candidates?.[0]?.content?.parts
  if (!Array.isArray(parts)) return ''
  return parts
    .filter((part) => !part?.thought && typeof part?.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim()
}

function stripJsonFences(text) {
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return fenced ? fenced[1].trim() : text
}

function parseRetryAfterSeconds(error) {
  const headerValue = typeof error?.headers?.get === 'function'
    ? error.headers.get('retry-after')
    : error?.headers?.['retry-after']
  if (headerValue !== undefined && headerValue !== null) {
    const numeric = Number(headerValue)
    if (Number.isFinite(numeric) && numeric > 0) return Math.ceil(numeric)
    const retryDateMs = Date.parse(String(headerValue))
    if (Number.isFinite(retryDateMs)) {
      const diffSeconds = Math.ceil((retryDateMs - Date.now()) / 1000)
      if (diffSeconds > 0) return diffSeconds
    }
  }

  const message = String(error?.message || '')
  const delayMatch = message.match(/retry(?:\s+in\s+|\s*delay["':\s]+)(\d+(?:\.\d+)?)\s*s/i)
  if (delayMatch) {
    const seconds = Math.ceil(Number(delayMatch[1]))
    if (Number.isFinite(seconds) && seconds > 0) return seconds
  }
  return null
}

export function sanitizeLogMessage(value) {
  return String(value || '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/AQ\.[0-9A-Za-z._-]+/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .slice(0, 240)
}

export function classifyVisionError(error) {
  const providerStatus = Number(error?.status ?? error?.statusCode)
  const message = String(error?.message || '')
  const errorName = String(error?.name || '')
  const errorCode = String(error?.code || '')

  if (
    providerStatus === 429
    || errorName === 'RateLimitError'
    || /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(message)
  ) {
    const retryAfterSeconds = parseRetryAfterSeconds(error)
    const waitHint = retryAfterSeconds
      ? `Please wait about ${retryAfterSeconds} seconds before trying again.`
      : 'Please wait a minute and try again, or retry after the daily free-tier reset at midnight Pacific Time.'
    return {
      httpStatus: 429,
      code: 'QUOTA_EXCEEDED',
      providerStatus: Number.isFinite(providerStatus) ? providerStatus : 429,
      retryAfterSeconds,
      clientMessage: `The free Gemini API quota has been reached. ${waitHint}`,
    }
  }

  if (providerStatus === 401 || providerStatus === 403 || errorName === 'AuthenticationError' || errorName === 'PermissionDeniedError') {
    return {
      httpStatus: 503,
      code: 'GEMINI_AUTH_ERROR',
      providerStatus,
      retryAfterSeconds: null,
      clientMessage: 'Gemini API authentication failed or access to the configured free-tier model is unavailable. Check GEMINI_API_KEY and GEMINI_MODEL in the backend .env file.',
    }
  }

  if (providerStatus === 400 || providerStatus === 404 || errorName === 'BadRequestError' || errorName === 'NotFoundError') {
    return {
      httpStatus: 502,
      code: 'GEMINI_REQUEST_ERROR',
      providerStatus,
      retryAfterSeconds: null,
      clientMessage: 'Gemini could not process this photo-analysis request with the current model or image format. Try JPG, PNG, or WEBP photos and verify GEMINI_MODEL.',
    }
  }

  if (errorCode === 'UNREADABLE_RESPONSE' || errorCode === 'INCOMPLETE_ANALYSIS' || errorCode === 'MISMATCHED_IDS' || errorCode === 'INVALID_OUTFIT_SELECTION') {
    return {
      httpStatus: 502,
      code: errorCode,
      providerStatus: null,
      retryAfterSeconds: null,
      clientMessage: 'Gemini could not extract clear clothing details from these photos. Try clearer, well-lit photos of individual items.',
    }
  }

  if (providerStatus === 503 || /UNAVAILABLE|high demand/i.test(message)) {
    return {
      httpStatus: 503,
      code: 'VISION_UNAVAILABLE',
      providerStatus: 503,
      retryAfterSeconds: null,
      clientMessage: 'Gemini Vision is temporarily experiencing high demand. Please wait a few seconds and try again.',
    }
  }

  return {
    httpStatus: 502,
    code: 'VISION_PROVIDER_ERROR',
    providerStatus: Number.isFinite(providerStatus) && providerStatus > 0 ? providerStatus : null,
    retryAfterSeconds: null,
    clientMessage: 'Gemini could not analyze these photos right now. Please try again later.',
  }
}

function isQuotaExhaustedError(error) {
  const status = Number(error?.status ?? error?.statusCode)
  const name = String(error?.name || '')
  const message = String(error?.message || '')
  return status === 429 || name === 'RateLimitError' || /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(message)
}

function isModelFallbackError(error) {
  const status = Number(error?.status ?? error?.statusCode)
  const name = String(error?.name || '')
  const message = String(error?.message || '')
  return (
    isQuotaExhaustedError(error)
    || status === 503
    || status === 404
    || status === 504
    || name === 'NotFoundError'
    || name === 'AbortError'
    || name === 'TimeoutError'
    || /fetch failed|ECONNRESET|ETIMEDOUT|socket hang up/i.test(message)
  )
}

function modelRequestConfig(candidateModel, extraConfig) {
  const supportsThinkingBudgetZero = /^gemini-3\.5-flash$/i.test(String(candidateModel || ''))
  return {
    ...extraConfig,
    ...(supportsThinkingBudgetZero ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  }
}

export async function generateWithModelFallback(ai, primaryModel, requestBuilder, allowFallback = true) {
  const candidates = allowFallback
    ? [...new Set([primaryModel, ...FALLBACK_GEMINI_MODELS].filter(Boolean))]
    : [primaryModel]

  const now = Date.now()
  const activeCandidates = candidates.filter((candidateModel) => {
    const cooldown = modelCooldownUntil.get(candidateModel)
    if (!cooldown) return true
    if (cooldown.until <= now) {
      modelCooldownUntil.delete(candidateModel)
      return true
    }
    return false
  })

  if (!activeCandidates.length) {
    const earliest = [...modelCooldownUntil.values()].sort((a, b) => a.until - b.until)[0]
    const waitSeconds = earliest ? Math.max(1, Math.ceil((earliest.until - now) / 1000)) : 60
    const err = new Error(`Quota exceeded. Please retry in ${waitSeconds}s.`)
    err.status = 429
    throw err
  }

  let lastError
  for (const candidateModel of activeCandidates) {
    try {
      const response = await ai.models.generateContent(requestBuilder(candidateModel))
      return { response, usedModel: candidateModel }
    } catch (error) {
      lastError = error
      if (isQuotaExhaustedError(error)) {
        const retrySeconds = parseRetryAfterSeconds(error) || 60
        modelCooldownUntil.set(candidateModel, {
          until: Date.now() + Math.min(retrySeconds, 24 * 60 * 60) * 1000,
        })
      }
      if (!isModelFallbackError(error)) {
        throw error
      }
    }
  }
  throw lastError
}

export async function analyzeImages({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  files,
  photoIds,
  client,
}) {
  const ai = client || new GoogleGenAI({ apiKey })
  const activeModel = model || DEFAULT_GEMINI_MODEL
  const contents = [
    {
      text: [
        'Analyze each clothing photo visually. Return exactly one result per photo in the same order and copy its supplied photoId exactly.',
        `Photo IDs in image order: ${photoIds.join(', ')}`,
        'Inspect each photograph carefully for its visible garment category (Tops for shirts, blouses, tees, sweaters, knitwear; Bottoms for pants, trousers, jeans, shorts, skirts; etc.), exact colours, visible patterns, design details (cut, neckline, sleeves, fit, fabric texture, wash, hardware), style, likely season, and suitable occasions.',
        'Only describe evidence visible in the image. Use Unknown when a property cannot be identified and do not infer details from filenames.',
        'Keep design concise (under 140 characters) and visualDescription concise (under 240 characters). Do not recommend outfits and do not generate or alter images.',
        'The category, pattern, style, season, and occasion values must match the supplied schema enums.',
      ].join('\n'),
    },
    ...files.flatMap((file, index) => [
      { text: `Photo ID: ${photoIds[index]}` },
      {
        inlineData: {
          data: file.buffer.toString('base64'),
          mimeType: file.detectedMimeType,
        },
      },
    ]),
  ]

  const { response } = await generateWithModelFallback(
    ai,
    activeModel,
    (candidateModel) => ({
      model: candidateModel,
      contents,
      config: modelRequestConfig(candidateModel, {
        temperature: 0.1,
        automaticContinuation: false,
        responseMimeType: 'application/json',
        responseJsonSchema: buildAnalysisSchema(photoIds.length),
        httpOptions: {
          timeout: 24000,
          retryOptions: {
            attempts: 1,
          },
        },
      }),
    }),
    !client,
  )

  const rawText = stripJsonFences(extractResponseText(response))
  if (!rawText) {
    throw createVisionError('Gemini returned an empty clothing analysis.', 'UNREADABLE_RESPONSE')
  }

  let parsed
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw createVisionError('Gemini returned an unreadable analysis.', 'UNREADABLE_RESPONSE')
  }

  const result = z.object({ items: z.array(analysisItemSchema) }).safeParse(parsed)
  if (!result.success || result.data.items.length !== photoIds.length) {
    throw createVisionError('Gemini returned an incomplete clothing analysis.', 'INCOMPLETE_ANALYSIS')
  }

  const expectedIds = new Set(photoIds)
  const returnedIds = new Set(result.data.items.map((item) => item.photoId))
  if (
    returnedIds.size !== photoIds.length
    || [...expectedIds].some((id) => !returnedIds.has(id))
  ) {
    throw createVisionError('Gemini returned mismatched photo identifiers.', 'MISMATCHED_IDS')
  }

  return result.data.items
}

export async function selectBestOutfitWithVision({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  files,
  items,
  occasion = '',
  season = '',
  client,
}) {
  const tops = items.filter((item) => item.category === 'Tops')
  const pants = items.filter((item) => item.category === 'Bottoms')
  if (!tops.length || !pants.length) {
    throw createVisionError('At least one top and one pant are required to compare outfits.', 'INVALID_OUTFIT_SELECTION')
  }

  const ai = client || new GoogleGenAI({ apiKey })
  const activeModel = model || DEFAULT_GEMINI_MODEL
  const totalCombinations = tops.length * pants.length
  const contextLines = [
    occasion ? `Preferred occasion: ${occasion}.` : '',
    season ? `Preferred season: ${season}.` : '',
  ].filter(Boolean)

  const contents = [
    {
      text: [
        'You are a Visual AI Fashion Stylist. Examine EVERY uploaded clothing photograph carefully—its actual visible colours, patterns, design (cut, neckline, sleeves, fit, fabric, wash, detailing), and style.',
        `There are ${tops.length} top(s) and ${pants.length} pant(s), forming ${totalCombinations} possible Top + Pant combinations.`,
        'Compare EVERY possible Top + Pant combination visually and choose ONLY ONE combination (exactly one topId and one pantId) that looks the best overall together.',
        'Base your decision strictly on the visual appearance in the photographs (colour harmony, pattern balance, silhouette/design proportion, fabric compatibility, and cohesive style). Never pick randomly and never use filenames.',
        'Do not suggest multiple outfits or alternative pairings. Return only the single best pair.',
        'In explanation (2 to 3 concise sentences), refer to the selected labels (for example Top 2 and Pant 3) and explain specifically why their visible colours, patterns, design, and style look great together.',
        ...contextLines,
      ].join('\n'),
    },
    ...files.flatMap((file, index) => {
      const item = items[index]
      const traits = [item.colour, item.pattern, item.design, item.style].filter(Boolean).join(', ')
      return [
        {
          text: `Item ${index + 1}: Label="${item.label}" | Category="${item.category}" | ID="${item.id}"${traits ? ` | Traits: ${traits}` : ''}`,
        },
        {
          inlineData: {
            data: file.buffer.toString('base64'),
            mimeType: file.detectedMimeType,
          },
        },
      ]
    }),
  ]

  const { response, usedModel } = await generateWithModelFallback(
    ai,
    activeModel,
    (candidateModel) => ({
      model: candidateModel,
      contents,
      config: modelRequestConfig(candidateModel, {
        temperature: 0.2,
        automaticContinuation: false,
        responseMimeType: 'application/json',
        responseJsonSchema: buildBestOutfitSchema(),
        httpOptions: {
          timeout: 24000,
          retryOptions: {
            attempts: 1,
          },
        },
      }),
    }),
    !client,
  )

  const rawText = stripJsonFences(extractResponseText(response))
  if (!rawText) {
    throw createVisionError('Gemini returned an empty outfit selection.', 'UNREADABLE_RESPONSE')
  }

  let parsed
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw createVisionError('Gemini returned an unreadable outfit selection.', 'UNREADABLE_RESPONSE')
  }

  const result = bestOutfitSelectionSchema.safeParse(parsed)
  if (!result.success) {
    throw createVisionError('Gemini returned an incomplete outfit selection.', 'INVALID_OUTFIT_SELECTION')
  }

  const chosenTop = tops.find((item) => item.id === result.data.topId)
  const chosenPant = pants.find((item) => item.id === result.data.pantId)
  if (!chosenTop || !chosenPant) {
    throw createVisionError('Gemini selected an invalid top or pant identifier.', 'MISMATCHED_IDS')
  }

  return {
    topId: chosenTop.id,
    pantId: chosenPant.id,
    topLabel: chosenTop.label,
    pantLabel: chosenPant.label,
    combinedLabel: `${chosenTop.label} + ${chosenPant.label}`,
    explanation: result.data.explanation,
    reasons: [result.data.colourHarmony, result.data.styleBalance].filter(Boolean),
    score: Math.round(result.data.compatibilityScore),
    comparedCount: totalCombinations,
    model: usedModel,
  }
}

const completeLookResponseSchema = z.object({
  recommendations: z.array(z.object({
    productId: z.string().trim().min(1),
    reason: z.string().trim().min(5).max(240),
  })).min(1).max(4),
})

export async function recommendCompleteLookWithVision({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  files = [],
  outfitPieces = [],
  catalogueProducts = [],
  occasion = '',
  season = '',
  client,
}) {
  const inStockProducts = catalogueProducts.filter((product) => product.isAvailable && product.stock > 0)
  const complementary = inStockProducts.filter((product) => (
    ['Shoes', 'Sandals', 'Bags', 'Necklaces', 'Bracelets', 'Earrings', 'Watches', 'Belts', 'Jackets', 'Accessories', 'Outerwear'].includes(product.category)
  ))
  const pool = (complementary.length ? complementary : inStockProducts).slice(0, 45)
  if (!pool.length) {
    return { recommendations: [], model: model || DEFAULT_GEMINI_MODEL }
  }

  const ai = client || new GoogleGenAI({ apiKey })
  const activeModel = model || DEFAULT_GEMINI_MODEL
  const productSummaryLines = pool.map((product) => (
    `- ID="${product.id}" | Name="${product.name}" | Category="${product.category}" | Gender="${product.gender}" | Price=₹${product.price} | Description="${product.description}"`
  ))
  const outfitSummary = outfitPieces.map((piece) => (
    `${piece.label || piece.category}: ${[piece.colour, piece.pattern, piece.design, piece.style].filter(Boolean).join(', ')}`
  )).join('\n')

  const contents = [
    {
      text: [
        'You are a Visual AI Fashion Stylist recommending complementary products to complete a customer’s chosen outfit.',
        'Inspect the customer’s chosen top and pant photographs visually and select 2 to 4 genuinely matching products from the store catalogue below (for example matching shoes/heels, handbag, necklace/accessories, or outerwear).',
        'Every recommendation MUST use an exact ID from the catalogue list below. Consider colour coordination, style, occasion, and outfit compatibility. Do NOT choose unrelated items.',
        occasion ? `Occasion context: ${occasion}.` : '',
        season ? `Season context: ${season}.` : '',
        outfitSummary ? `Chosen outfit traits:\n${outfitSummary}` : '',
        `Store catalogue (${pool.length} available items):\n${productSummaryLines.join('\n')}`,
      ].filter(Boolean).join('\n'),
    },
    ...files.flatMap((file, index) => [
      { text: `Chosen garment ${index + 1}: ${outfitPieces[index]?.label || 'Garment'}` },
      {
        inlineData: {
          data: file.buffer.toString('base64'),
          mimeType: file.detectedMimeType,
        },
      },
    ]),
  ]

  const { response, usedModel } = await generateWithModelFallback(
    ai,
    activeModel,
    (candidateModel) => ({
      model: candidateModel,
      contents,
      config: modelRequestConfig(candidateModel, {
        temperature: 0.2,
        automaticContinuation: false,
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: {
            recommendations: {
              type: 'array',
              minItems: 1,
              maxItems: Math.min(4, pool.length),
              items: {
                type: 'object',
                properties: {
                  productId: { type: 'string' },
                  reason: { type: 'string' },
                },
                required: ['productId', 'reason'],
              },
            },
          },
          required: ['recommendations'],
        },
        httpOptions: {
          timeout: 24000,
          retryOptions: { attempts: 1 },
        },
      }),
    }),
    !client,
  )

  const rawText = stripJsonFences(extractResponseText(response))
  if (!rawText) {
    throw createVisionError('Gemini returned an empty Complete Your Look response.', 'UNREADABLE_RESPONSE')
  }

  let parsed
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw createVisionError('Gemini returned an unreadable Complete Your Look response.', 'UNREADABLE_RESPONSE')
  }

  const validated = completeLookResponseSchema.safeParse(parsed)
  if (!validated.success) {
    throw createVisionError('Gemini returned an incomplete Complete Your Look recommendation.', 'INVALID_OUTFIT_SELECTION')
  }

  const productById = new Map(pool.map((product) => [product.id, product]))
  const seen = new Set()
  const recommendations = []
  for (const rec of validated.data.recommendations) {
    if (seen.has(rec.productId)) continue
    const product = productById.get(rec.productId)
    if (!product) continue
    seen.add(rec.productId)
    recommendations.push({ product, reason: rec.reason })
  }

  if (!recommendations.length) {
    throw createVisionError('Gemini did not match any valid products from the catalogue.', 'MISMATCHED_IDS')
  }

  return { recommendations, model: usedModel }
}
