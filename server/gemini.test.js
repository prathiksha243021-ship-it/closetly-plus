import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeImages, classifyVisionError, clearModelCooldowns, DEFAULT_GEMINI_MODEL, generateWithModelFallback, recommendCompleteLookWithVision, sanitizeLogMessage, selectBestOutfitWithVision } from './gemini.js'

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

test('analyzeImages uses models.generateContent and normalizes structured output', async () => {
  let capturedRequest = null
  const mockClient = {
    models: {
      generateContent: async (params) => {
        capturedRequest = params
        return {
          text: JSON.stringify({
            items: [
              {
                photoId: 'stylist:1',
                name: '  Ivory linen blouse  ',
                category: 'tops',
                subcategory: 'Blouse',
                colour: 'Ivory',
                pattern: 'solid',
                style: 'minimalist',
                season: 'all seasons',
                occasion: 'office',
                visualDescription: 'A relaxed ivory button-front blouse.',
                confidence: '0.94',
              },
            ],
          }),
        }
      },
    },
  }

  const items = await analyzeImages({
    apiKey: 'unused-with-mock',
    files: [{ buffer: pngSignature, detectedMimeType: 'image/png' }],
    photoIds: ['stylist:1'],
    client: mockClient,
  })

  assert.equal(capturedRequest.model, DEFAULT_GEMINI_MODEL)
  assert.equal(capturedRequest.config.responseMimeType, 'application/json')
  assert.equal(capturedRequest.config.httpOptions.retryOptions.attempts, 1)
  assert.equal(capturedRequest.contents[2].inlineData.mimeType, 'image/png')
  assert.equal(items.length, 1)
  assert.equal(items[0].category, 'Tops')
  assert.equal(items[0].pattern, 'Solid')
  assert.equal(items[0].style, 'Minimalist')
  assert.equal(items[0].season, 'All Seasons')
  assert.equal(items[0].occasion, 'Office')
  assert.equal(items[0].confidence, 0.94)
})

test('analyzeImages rejects unreadable or mismatched photo IDs', async () => {
  const mismatchedClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          items: [
            {
              photoId: 'wrong-id',
              name: 'Black tee',
              category: 'Tops',
              subcategory: 'T-shirt',
              colour: 'Black',
              pattern: 'Solid',
              style: 'Casual',
              season: 'Summer',
              occasion: 'Casual',
              visualDescription: 'Black cotton tee.',
              confidence: 0.9,
            },
          ],
        }),
      }),
    },
  }

  await assert.rejects(
    () => analyzeImages({
      apiKey: 'unused',
      files: [{ buffer: pngSignature, detectedMimeType: 'image/png' }],
      photoIds: ['stylist:1'],
      client: mismatchedClient,
    }),
    (error) => error.code === 'MISMATCHED_IDS',
  )
})

test('classifyVisionError returns HTTP 429 with retry guidance and redacts API keys', () => {
  const quotaError = Object.assign(new Error('429 RESOURCE_EXHAUSTED: Please retry in 28s.'), {
    status: 429,
  })
  const classified = classifyVisionError(quotaError)
  assert.equal(classified.httpStatus, 429)
  assert.equal(classified.code, 'QUOTA_EXCEEDED')
  assert.equal(classified.retryAfterSeconds, 28)
  assert.match(classified.clientMessage, /28 seconds/)

  const sanitized = sanitizeLogMessage('Request failed at ?key=AIzaSySecretKey1234567890&x=1 with Bearer abc.def.ghi and AQ.Ab8RN6SecretToken123')
  assert.equal(sanitized.includes('AIzaSySecretKey1234567890'), false)
  assert.equal(sanitized.includes('AQ.Ab8RN6SecretToken123'), false)
  assert.equal(sanitized.includes('abc.def.ghi'), false)
  assert.match(sanitized, /\[REDACTED/)
})

test('selectBestOutfitWithVision sends all tops and pants visually and returns exactly one valid combination', async () => {
  let capturedRequest = null
  const mockClient = {
    models: {
      generateContent: async (params) => {
        capturedRequest = params
        return {
          text: JSON.stringify({
            topId: 't2',
            pantId: 'p2',
            explanation: 'Top 2 in crisp ivory linen balances the tailored navy cut of Pant 2 for a clean, effortless pairing.',
            colourHarmony: 'Ivory and deep navy create classic high-contrast balance.',
            styleBalance: 'Relaxed woven top pairs neatly with structured trousers.',
            compatibilityScore: 94,
          }),
        }
      },
    },
  }

  const items = [
    { id: 't1', label: 'Top 1', category: 'Tops', colour: 'Orange', pattern: 'Floral', design: 'Puff sleeve', style: 'Bohemian' },
    { id: 't2', label: 'Top 2', category: 'Tops', colour: 'Ivory', pattern: 'Solid', design: 'Relaxed collar', style: 'Classic' },
    { id: 't3', label: 'Top 3', category: 'Tops', colour: 'Neon Green', pattern: 'Print', design: 'Hoodie', style: 'Sporty' },
    { id: 'p1', label: 'Pant 1', category: 'Bottoms', colour: 'Red', pattern: 'Stripe', design: 'Track pant', style: 'Sporty' },
    { id: 'p2', label: 'Pant 2', category: 'Bottoms', colour: 'Navy', pattern: 'Solid', design: 'Tailored trouser', style: 'Classic' },
  ]
  const files = items.map(() => ({ buffer: pngSignature, detectedMimeType: 'image/png' }))

  const best = await selectBestOutfitWithVision({
    apiKey: 'unused',
    files,
    items,
    client: mockClient,
  })

  assert.equal(capturedRequest.contents.filter((part) => part.inlineData).length, 5)
  assert.equal(best.topId, 't2')
  assert.equal(best.pantId, 'p2')
  assert.equal(best.combinedLabel, 'Top 2 + Pant 2')
  assert.equal(best.comparedCount, 6)
  assert.equal(best.score, 94)
  assert.match(best.explanation, /Top 2/)
})

test('selectBestOutfitWithVision rejects invalid top/pant IDs instead of fabricating a match', async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          topId: 'non-existent-top',
          pantId: 'p1',
          explanation: 'Looks great together.',
          colourHarmony: 'Balanced neutrals.',
          styleBalance: 'Clean classic lines.',
          compatibilityScore: 88,
        }),
      }),
    },
  }

  const items = [
    { id: 't1', label: 'Top 1', category: 'Tops' },
    { id: 'p1', label: 'Pant 1', category: 'Bottoms' },
  ]
  const files = items.map(() => ({ buffer: pngSignature, detectedMimeType: 'image/png' }))

  await assert.rejects(
    () => selectBestOutfitWithVision({ apiKey: 'unused', files, items, client: mockClient }),
    (error) => error.code === 'MISMATCHED_IDS',
  )
})

test('recommendCompleteLookWithVision matches database catalogue products to the chosen outfit', async () => {
  const catalogueProducts = [
    { id: 'prod-heels', name: 'Silver Strappy Heels', category: 'Shoes', gender: 'Women', price: 210, description: 'Metallic silver heels', isAvailable: true, stock: 5 },
    { id: 'prod-bag', name: 'Black Leather Handbag', category: 'Bags', gender: 'Women', price: 195, description: 'Black handbag with silver clasp', isAvailable: true, stock: 4 },
    { id: 'prod-unavail', name: 'Hidden Scarf', category: 'Accessories', gender: 'Unisex', price: 50, description: 'Unavailable', isAvailable: false, stock: 0 },
  ]
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          recommendations: [
            { productId: 'prod-heels', reason: 'Metallic silver heels lift the all-black outfit cleanly.' },
            { productId: 'prod-bag', reason: 'Structured black leather echoes the trousers.' },
            { productId: 'hallucinated-id', reason: 'Should be ignored' },
          ],
        }),
      }),
    },
  }

  const result = await recommendCompleteLookWithVision({
    apiKey: 'unused',
    files: [{ buffer: pngSignature, detectedMimeType: 'image/png' }],
    outfitPieces: [{ id: 't1', label: 'Top 1', category: 'Tops', colour: 'Black' }],
    catalogueProducts,
    client: mockClient,
  })

  assert.equal(result.recommendations.length, 2)
  assert.equal(result.recommendations[0].product.id, 'prod-heels')
  assert.equal(result.recommendations[1].product.id, 'prod-bag')
})

test('generateWithModelFallback switches models cleanly on 429 quota and skips cooled-down models', async () => {
  clearModelCooldowns()
  const triedModels = []
  const mockAi = {
    models: {
      generateContent: async ({ model }) => {
        triedModels.push(model)
        if (model === 'gemini-3.6-flash') {
          const err = new Error('RESOURCE_EXHAUSTED. Please retry in 64210s.')
          err.status = 429
          throw err
        }
        return { text: '{"ok":true}' }
      },
    },
  }

  try {
    const first = await generateWithModelFallback(mockAi, 'gemini-3.6-flash', (m) => ({ model: m }), true)
    assert.equal(first.usedModel, 'gemini-3.1-flash-lite')
    assert.deepEqual(triedModels, ['gemini-3.6-flash', 'gemini-3.1-flash-lite'])

    // Subsequent call skips the exhausted model without retrying it
    const second = await generateWithModelFallback(mockAi, 'gemini-3.6-flash', (m) => ({ model: m }), true)
    assert.equal(second.usedModel, 'gemini-3.1-flash-lite')
    assert.deepEqual(triedModels, ['gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite'])
  } finally {
    clearModelCooldowns()
  }
})
