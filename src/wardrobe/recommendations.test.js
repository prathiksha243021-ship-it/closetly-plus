import assert from 'node:assert/strict'
import test from 'node:test'
import { assignStylistLabels, getOutfitRecommendations, getWardrobeGaps, selectBestStylistOutfit } from './recommendations.js'

function clothing(id, category, details = {}) {
  return {
    id,
    name: id,
    category,
    colour: 'Black',
    pattern: 'Solid',
    style: 'Classic',
    season: 'Spring',
    occasion: 'Office',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...details,
  }
}

test('generates distinct complete combinations from wardrobe pieces and scores the selected occasion', () => {
  const items = [
    clothing('office-top', 'Tops'),
    clothing('casual-top', 'Tops', { occasion: 'Casual', style: 'Casual', colour: 'White' }),
    clothing('black-trousers', 'Bottoms'),
    clothing('blue-jeans', 'Bottoms', { occasion: 'Casual', style: 'Casual', colour: 'Blue' }),
    clothing('office-shoes', 'Shoes'),
    clothing('casual-shoes', 'Shoes', { occasion: 'Casual', style: 'Casual', colour: 'White' }),
    clothing('brown-bag', 'Bags', { occasion: 'Everyday', season: 'All Seasons' }),
  ]

  const officeLooks = getOutfitRecommendations(items, 'Office', 'Spring')
  const casualLooks = getOutfitRecommendations(items, 'Casual', 'Spring')

  assert.equal(officeLooks.length, 8)
  assert.equal(new Set(officeLooks.map((look) => look.id)).size, officeLooks.length)
  assert.ok(officeLooks.every((look) => look.isComplete))
  assert.ok(officeLooks.every((look) => look.itemIds.every((id) => items.some((item) => item.id === id))))
  assert.ok(officeLooks[0].reasons.some((reason) => reason.includes('style')))
  assert.ok(officeLooks[0].score >= officeLooks[1].score)

  const officeCombination = officeLooks.find((look) => (
    look.itemIds.includes('office-top')
    && look.itemIds.includes('black-trousers')
    && look.itemIds.includes('office-shoes')
  ))
  const casualCombination = casualLooks.find((look) => (
    look.itemIds.includes('office-top')
    && look.itemIds.includes('black-trousers')
    && look.itemIds.includes('office-shoes')
  ))
  assert.ok(officeCombination.score > casualCombination.score)
})

test('returns explicitly incomplete combinations and missing-category guidance', () => {
  const top = clothing('white-shirt', 'Tops')
  const bottom = clothing('blue-jeans', 'Bottoms', { colour: 'Blue' })
  const partialLooks = getOutfitRecommendations([top, bottom])

  assert.equal(partialLooks.length, 1)
  assert.equal(partialLooks[0].isComplete, false)
  assert.deepEqual(partialLooks[0].missingCategories, ['shoes'])
  assert.deepEqual(getWardrobeGaps([top]), ['bottoms or a dress', 'shoes'])
  assert.deepEqual(getOutfitRecommendations([top]), [])
})

test('creates a dress-and-shoes complete look without requiring a top or bottom', () => {
  const items = [
    clothing('floral-dress', 'Dresses', { colour: 'Red', pattern: 'Floral' }),
    clothing('black-heels', 'Shoes'),
  ]

  const [look] = getOutfitRecommendations(items, 'Party')

  assert.equal(look.isComplete, true)
  assert.deepEqual(new Set(look.itemIds), new Set(items.map((item) => item.id)))
  assert.equal(look.occasion, 'Party')
})

test('requires a temporary stylist upload in every generated combination', () => {
  const uploadedItem = clothing('temporary-top', 'Tops', { style: 'Minimalist' })
  const items = [
    clothing('saved-top', 'Tops'),
    clothing('saved-bottom', 'Bottoms'),
    clothing('saved-shoes', 'Shoes'),
    uploadedItem,
  ]

  const looks = getOutfitRecommendations(items, 'Office', 'Spring', uploadedItem.id)

  assert.equal(looks.length, 1)
  assert.ok(looks[0].itemIds.includes(uploadedItem.id))
  assert.ok(looks[0].itemIds.includes('saved-bottom'))
  assert.ok(looks[0].itemIds.includes('saved-shoes'))
  assert.ok(!looks[0].itemIds.includes('saved-top'))
})

test('ranks combinations around multiple selected uploads and keeps every focused item represented', () => {
  const top = clothing('uploaded-black-top', 'Tops', { colour: 'Black' })
  const bottoms = [
    clothing('uploaded-blue-jeans', 'Bottoms', { colour: 'Blue' }),
    clothing('uploaded-beige-skirt', 'Bottoms', { colour: 'Beige' }),
    clothing('uploaded-red-trousers', 'Bottoms', { colour: 'Red' }),
  ]
  const shoes = clothing('wardrobe-white-shoes', 'Shoes', { colour: 'White' })
  const focusIds = [top.id, ...bottoms.map((item) => item.id)]

  const looks = getOutfitRecommendations([top, ...bottoms, shoes], '', '', '', focusIds)

  assert.equal(looks.length, 3)
  assert.ok(looks.every((look) => look.itemIds.includes(top.id)))
  assert.deepEqual(
    new Set(looks.map((look) => bottoms.find((bottom) => look.itemIds.includes(bottom.id))?.id)),
    new Set(bottoms.map((bottom) => bottom.id)),
  )
  assert.ok(looks.every((look) => look.itemIds.includes(shoes.id)))
  assert.ok(looks[0].score >= looks[1].score)
})

test('offers focused wardrobe accessories as separate alternatives', () => {
  const top = clothing('wardrobe-top', 'Tops', { colour: 'Black' })
  const bottom = clothing('wardrobe-bottom', 'Bottoms', { colour: 'Blue' })
  const shoes = clothing('wardrobe-shoes', 'Shoes', { colour: 'White' })
  const bags = [
    clothing('selected-tan-bag', 'Bags', { colour: 'Tan' }),
    clothing('selected-black-bag', 'Bags', { colour: 'Black' }),
  ]

  const looks = getOutfitRecommendations([top, bottom, shoes, ...bags], '', '', '', bags.map((bag) => bag.id))

  assert.ok(looks.some((look) => look.itemIds.includes(bags[0].id)))
  assert.ok(looks.some((look) => look.itemIds.includes(bags[1].id)))
  assert.ok(looks.every((look) => look.itemIds.some((id) => bags.some((bag) => bag.id === id))))
})

test('compares 4 tops and 3 pants and selects ONLY ONE strongest combination by visual attributes', () => {
  const uploaded = assignStylistLabels([
    clothing('t1', 'Tops', { name: 'pant_3_fake_filename', colour: 'Orange', pattern: 'Floral', style: 'Bohemian', occasion: 'Party', season: 'Summer' }),
    clothing('t2', 'Tops', { name: 'img_99', colour: 'Ivory', pattern: 'Solid', style: 'Classic', occasion: 'Office', season: 'Spring' }),
    clothing('t3', 'Tops', { name: 'img_100', colour: 'Green', pattern: 'Check', style: 'Sporty', occasion: 'Casual', season: 'Autumn' }),
    clothing('t4', 'Tops', { name: 'img_101', colour: 'Purple', pattern: 'Stripe', style: 'Streetwear', occasion: 'Party', season: 'Winter' }),
    clothing('p1', 'Bottoms', { name: 'img_201', colour: 'Yellow', pattern: 'Print', style: 'Streetwear', occasion: 'Party', season: 'Summer' }),
    clothing('p2', 'Bottoms', { name: 'img_202', colour: 'Red', pattern: 'Stripe', style: 'Sporty', occasion: 'Casual', season: 'Winter' }),
    clothing('p3', 'Bottoms', { name: 'img_203', colour: 'Navy', pattern: 'Solid', style: 'Classic', occasion: 'Office', season: 'Spring' }),
  ])

  const best = selectBestStylistOutfit(uploaded)

  assert.ok(best)
  assert.equal(best.comparedCount, 12)
  assert.equal(best.headline, 'Your Best Outfit: Top 2 + Pant 3')
  assert.deepEqual(best.itemIds, ['t2', 'p3'])
  assert.equal(best.isComplete, true)
  assert.match(best.explanation, /Top 2/)
  assert.match(best.explanation, /Pant 3/)
  assert.match(best.explanation, /compatibility/i)
})

test('returns null instead of fabricating a recommendation when photos cannot form a valid outfit', () => {
  const onlyTops = assignStylistLabels([
    clothing('t1', 'Tops', { colour: 'White' }),
    clothing('u1', 'Unknown', { colour: '' }),
  ])
  assert.equal(selectBestStylistOutfit(onlyTops), null)
})
