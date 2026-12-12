const NEUTRAL_COLOURS = new Set([
  'black', 'white', 'gray', 'grey', 'beige', 'cream', 'ivory', 'tan',
  'taupe', 'brown', 'navy', 'denim', 'camel', 'khaki', 'charcoal',
])

const COLOUR_FAMILIES = {
  red: ['red', 'burgundy', 'wine', 'rust'],
  orange: ['orange', 'coral', 'peach', 'rust'],
  yellow: ['yellow', 'mustard', 'gold'],
  green: ['green', 'olive', 'sage', 'mint'],
  blue: ['blue', 'navy', 'teal', 'turquoise'],
  purple: ['purple', 'violet', 'lavender', 'plum'],
  pink: ['pink', 'rose', 'magenta'],
}

const COMPLEMENTARY_FAMILIES = [
  ['red', 'green'],
  ['orange', 'blue'],
  ['yellow', 'purple'],
]

const ADJACENT_FAMILIES = [
  ['red', 'orange'],
  ['orange', 'yellow'],
  ['yellow', 'green'],
  ['green', 'blue'],
  ['blue', 'purple'],
  ['purple', 'pink'],
  ['pink', 'red'],
]

const CATEGORY_LABEL_PREFIX = {
  Tops: 'Top',
  Bottoms: 'Pant',
  Dresses: 'Dress',
  Outerwear: 'Outerwear',
  Shoes: 'Shoes',
  Bags: 'Bag',
  Accessories: 'Accessory',
}

const MAX_ROLE_CANDIDATES = 18
const MAX_RECOMMENDATIONS = 48

function normalize(value) {
  return String(value || '').trim().toLowerCase()
}

function knownValue(value) {
  const trimmed = String(value || '').trim()
  return trimmed && trimmed.toLowerCase() !== 'unknown' ? trimmed : ''
}

function colourFamily(colour) {
  const value = normalize(colour)
  for (const [family, words] of Object.entries(COLOUR_FAMILIES)) {
    if (words.some((word) => value.includes(word))) return family
  }
  return ''
}

function calculateColourPoints(items) {
  const colours = items.map((item) => normalize(knownValue(item.colour))).filter(Boolean)
  if (!colours.length) return { points: 0, reason: '' }

  const families = [...new Set(colours.map(colourFamily).filter(Boolean))]
  const allNeutral = colours.every((colour) => [...NEUTRAL_COLOURS].some((word) => colour.includes(word)))
  if (allNeutral) return { points: 25, reason: 'A balanced neutral palette' }
  if (families.length === 1 && colours.length === items.length) {
    return { points: 24, reason: 'A cohesive colour story' }
  }
  if (colours.length >= 2 && colours.length === items.length && families.length) {
    const includesNeutral = colours.some((colour) => [...NEUTRAL_COLOURS].some((word) => colour.includes(word)))
    if (includesNeutral) return { points: 21, reason: 'A colour grounded by versatile neutrals' }

    const hasFamilyPair = (pairs) => pairs.some(([first, second]) => (
      families.includes(first) && families.includes(second)
    ))
    if (hasFamilyPair(COMPLEMENTARY_FAMILIES)) {
      return { points: 22, reason: 'A considered complementary colour pairing' }
    }
    if (hasFamilyPair(ADJACENT_FAMILIES)) {
      return { points: 19, reason: 'A harmonious combination of neighbouring hues' }
    }
    return { points: 14, reason: 'A distinctive mix of colour' }
  }
  return { points: 0, reason: '' }
}

function calculatePatternPoints(items) {
  const patterns = items.map((item) => normalize(knownValue(item.pattern))).filter(Boolean)
  if (!patterns.length) return { points: 0, reason: '' }
  const prints = patterns.filter((pattern) => pattern !== 'solid')
  if (prints.length === 0) return { points: 10, reason: 'Clean, understated textures' }
  if (prints.length === 1) return { points: 8, reason: 'One print gives the look a focal point' }
  if (new Set(prints).size === 1) return { points: 8, reason: 'A repeated print ties the look together' }
  return { points: 3, reason: 'A playful mix of prints' }
}

function calculateStylePoints(items) {
  const styles = items.map((item) => normalize(knownValue(item.style))).filter(Boolean)
  if (!styles.length) return { points: 0, reason: '' }

  const counts = styles.reduce((result, style) => {
    result.set(style, (result.get(style) || 0) + 1)
    return result
  }, new Map())
  const [leadingStyle, leadingCount] = [...counts.entries()].sort((first, second) => second[1] - first[1])[0]
  const label = leadingStyle.replace(/\b\w/g, (letter) => letter.toUpperCase())

  if (styles.length === 1) return { points: 4, reason: `A ${label.toLowerCase()} style anchor` }
  if (leadingCount === styles.length) return { points: 10, reason: `A consistent ${label.toLowerCase()} style` }
  if (leadingCount >= Math.ceil(styles.length / 2)) {
    return { points: 7, reason: `Several pieces share a ${label.toLowerCase()} style` }
  }
  return { points: 3, reason: 'A considered mix of personal styles' }
}

function preferencePoints(items, field, preference, weight) {
  const values = items.map((item) => normalize(knownValue(item[field])))
  if (!preference) {
    const specifiedValues = values.filter(Boolean)
    if (specifiedValues.length === items.length && new Set(specifiedValues).size === 1) {
      const direction = field === 'occasion' ? `${items[0][field]} occasion` : `${items[0][field]} season`
      return { points: weight, reason: `Pieces share a ${direction}` }
    }
    if (specifiedValues.length >= Math.ceil(items.length / 2) && new Set(specifiedValues).size === 1) {
      return { points: Math.round(weight / 2), reason: 'Several pieces share a wardrobe direction' }
    }
    return { points: 0, reason: '' }
  }
  const selected = normalize(preference)
  const specifiedValues = values.filter(Boolean)
  if (!specifiedValues.length) return { points: 0, reason: '' }
  const directMatches = specifiedValues.filter((value) => value === selected).length
  const matching = specifiedValues.filter((value) => (
    value === selected
    || value === 'all seasons'
    || value === 'all occasions'
    || (field === 'occasion' && value === 'everyday')
    || (field === 'season' && selected === 'all seasons')
  )).length

  if (matching === specifiedValues.length) {
    if (directMatches === specifiedValues.length) {
      return { points: weight, reason: field === 'occasion' ? `Selected for ${preference}` : `Works for ${preference}` }
    }
    return {
      points: Math.round(weight * 0.65),
      reason: field === 'occasion' ? `Everyday pieces can work for ${preference}` : 'Flexible season coverage',
    }
  }
  if (matching > 0) {
    return {
      points: Math.round(weight * matching / specifiedValues.length),
      reason: `Some pieces suit ${preference}`,
    }
  }
  return { points: 0, reason: '' }
}

function missingCategoriesFor(items) {
  const hasTop = items.some((item) => item.category === 'Tops')
  const hasBottom = items.some((item) => item.category === 'Bottoms')
  const hasDress = items.some((item) => item.category === 'Dresses')
  const hasShoes = items.some((item) => item.category === 'Shoes')
  const missing = []

  if (!hasTop && !hasDress) missing.push('a top or dress')
  else if (hasTop && !hasBottom && !hasDress) missing.push('bottoms or a dress')
  if (!hasShoes) missing.push('shoes')
  return missing
}

function roleCandidates(items, category) {
  return items
    .filter((item) => item.category === category)
    .sort((first, second) => String(second.createdAt || '').localeCompare(String(first.createdAt || '')))
    .slice(0, MAX_ROLE_CANDIDATES)
}

function buildRecommendation(pieces, occasion, season, isComplete) {
  const uniquePieces = [...new Map(pieces.map((item) => [item.id, item])).values()]
  const missingCategories = missingCategoriesFor(uniquePieces)
  const colour = calculateColourPoints(uniquePieces)
  const pattern = calculatePatternPoints(uniquePieces)
  const style = calculateStylePoints(uniquePieces)
  const occasionFit = preferencePoints(uniquePieces, 'occasion', occasion, 15)
  const seasonFit = preferencePoints(uniquePieces, 'season', season, 10)
  const score = (isComplete ? 30 : 10) + colour.points + pattern.points + style.points + occasionFit.points + seasonFit.points
  const reasons = [
    isComplete ? 'A complete outfit with shoes' : `Incomplete look — add ${missingCategories.join(' and ')} to finish`,
    colour.reason,
    pattern.reason,
    style.reason,
    occasionFit.reason,
    seasonFit.reason,
  ].filter(Boolean)
  const pieceOccasions = [...new Set(uniquePieces.map((item) => normalize(item.occasion)).filter(Boolean))]
  const outfitOccasion = occasion || (pieceOccasions.length === 1 ? uniquePieces.find((item) => item.occasion)?.occasion : '')
  const pieceStyles = [...new Set(uniquePieces.map((item) => normalize(item.style)).filter(Boolean))]
  const outfitStyle = pieceStyles.length === 1 ? uniquePieces.find((item) => item.style)?.style : ''
  const context = occasion || outfitOccasion || outfitStyle || 'Everyday'
  const corePieces = uniquePieces.filter((item) => ['Tops', 'Bottoms', 'Dresses'].includes(item.category))
  const outfitPiecesName = corePieces.slice(0, 2).map((item) => item.name).join(' & ')

  return {
    id: uniquePieces.map((item) => item.id).sort().join(':'),
    itemIds: uniquePieces.map((item) => item.id),
    pieces: uniquePieces,
    isComplete,
    missingCategories,
    occasion: outfitOccasion,
    score,
    reasons: reasons.length ? reasons : ['A complete look built from pieces you already own'],
    name: `${context} · ${outfitPiecesName || 'A considered look'}`,
  }
}

export function getWardrobeGaps(items) {
  return missingCategoriesFor(items)
}

export function getOutfitRecommendations(items, occasion = '', season = '', requiredItemId = '', focusItemIds = []) {
  const requiredItem = items.find((item) => item.id === requiredItemId)
  const focusIds = new Set(focusItemIds)
  const candidatesFor = (category) => (
    requiredItem?.category === category ? [requiredItem] : roleCandidates(items, category)
  )
  const tops = candidatesFor('Tops')
  const bottoms = candidatesFor('Bottoms')
  const dresses = candidatesFor('Dresses')
  const shoes = candidatesFor('Shoes')
  const outerwear = candidatesFor('Outerwear')
  const bags = candidatesFor('Bags')
  const accessories = candidatesFor('Accessories')
  const completeBases = []

  tops.forEach((top) => bottoms.forEach((bottom) => shoes.forEach((shoe) => {
    completeBases.push([top, bottom, shoe])
  })))
  dresses.forEach((dress) => shoes.forEach((shoe) => completeBases.push([dress, shoe])))

  const optionalCategories = [outerwear, bags, accessories]
  const bestOptionalPieces = (base) => {
    const selected = [...base]
    optionalCategories.forEach((categoryItems) => {
      const candidate = categoryItems
        .filter((item) => !selected.some((piece) => piece.id === item.id))
        .map((item) => ({ item, score: buildRecommendation([...selected, item], occasion, season, false).score }))
        .sort((first, second) => second.score - first.score || first.item.id.localeCompare(second.item.id))[0]?.item
      if (candidate) selected.push(candidate)
    })
    return selected.slice(base.length)
  }
  const optionalPieceCombinations = (base) => {
    if (!focusIds.size) return [bestOptionalPieces(base)]

    return optionalCategories.reduce((combinations, categoryItems) => {
      const ranked = categoryItems
        .filter((item) => !base.some((piece) => piece.id === item.id))
        .map((item) => ({ item, score: buildRecommendation([...base, item], occasion, season, false).score }))
        .sort((first, second) => second.score - first.score || first.item.id.localeCompare(second.item.id))
      const focused = ranked.filter(({ item }) => focusIds.has(item.id)).slice(0, 6)
      const candidates = [...new Map([...focused, ...ranked.slice(0, 1)].map(({ item }) => [item.id, item])).values()]
      return combinations.flatMap((combination) => [
        combination,
        ...candidates.map((item) => [...combination, item]),
      ])
    }, [[]])
  }

  const buildRecommendations = (bases, isComplete) => {
    const recommendations = new Map()
    bases.forEach((base) => {
      optionalPieceCombinations(base).forEach((optionalPieces) => {
        const recommendation = buildRecommendation([...base, ...optionalPieces], occasion, season, isComplete)
        if (recommendation.pieces.length < 2) return
        if (focusIds.size && !recommendation.itemIds.some((id) => focusIds.has(id))) return
        if (!recommendations.has(recommendation.id)) recommendations.set(recommendation.id, recommendation)
      })
    })
    return [...recommendations.values()].sort(
      (first, second) => second.score - first.score || first.id.localeCompare(second.id),
    )
  }

  const completeRecommendations = buildRecommendations(completeBases, true)
  if (completeRecommendations.length) return completeRecommendations.slice(0, MAX_RECOMMENDATIONS)

  const partialBases = []
  if (!shoes.length) {
    tops.forEach((top) => bottoms.forEach((bottom) => partialBases.push([top, bottom])))
    dresses.forEach((dress) => partialBases.push([dress]))
    if (!bottoms.length && !dresses.length) tops.forEach((top) => partialBases.push([top]))
    if (!tops.length && !dresses.length) bottoms.forEach((bottom) => partialBases.push([bottom]))
  } else {
    if (tops.length && !bottoms.length && !dresses.length) {
      tops.forEach((top) => shoes.forEach((shoe) => partialBases.push([top, shoe])))
    }
    if (bottoms.length && !tops.length && !dresses.length) {
      bottoms.forEach((bottom) => shoes.forEach((shoe) => partialBases.push([bottom, shoe])))
    }
  }

  return buildRecommendations(partialBases, false).slice(0, MAX_RECOMMENDATIONS)
}

export function assignStylistLabels(entries) {
  const categoryCounts = new Map()
  return entries.map((entry, index) => {
    const category = entry.analysis?.category || entry.category || ''
    const prefix = CATEGORY_LABEL_PREFIX[category]
    if (!prefix) {
      return {
        ...entry,
        uploadNumber: entry.uploadNumber || index + 1,
        stylistLabel: `Photo ${entry.uploadNumber || index + 1}`,
      }
    }
    const nextNumber = (categoryCounts.get(prefix) || 0) + 1
    categoryCounts.set(prefix, nextNumber)
    return {
      ...entry,
      uploadNumber: entry.uploadNumber || index + 1,
      stylistLabel: `${prefix} ${nextNumber}`,
    }
  })
}

function summarizePieceVisuals(piece) {
  const label = piece.stylistLabel || piece.name
  const traits = [knownValue(piece.colour), knownValue(piece.pattern), knownValue(piece.style)].filter(Boolean)
  return traits.length ? `${label} (${traits.join(', ')})` : label
}

function buildStylistExplanation(pieces, colour, pattern, style, occasionFit, seasonFit) {
  const pieceSummary = pieces.map(summarizePieceVisuals).join(' + ')
  const notes = [
    colour.reason ? colour.reason.toLowerCase() : '',
    pattern.reason ? pattern.reason.toLowerCase() : '',
    style.reason ? style.reason.toLowerCase() : '',
    occasionFit.reason ? occasionFit.reason.toLowerCase() : '',
    seasonFit.reason ? seasonFit.reason.toLowerCase() : '',
  ].filter(Boolean)

  if (!notes.length) {
    return `${pieceSummary} offers the strongest overall visual compatibility from your uploaded items.`
  }
  return `${pieceSummary} pairs best with ${notes.join(', ')}, creating the strongest overall visual compatibility.`
}

export function selectBestStylistOutfit(items, occasion = '', season = '', focusItemIds = []) {
  const recognizedItems = items.filter((item) => Boolean(CATEGORY_LABEL_PREFIX[item.category]))
  if (recognizedItems.length < 2) return null

  const focusIds = new Set(focusItemIds)
  const byCategory = (category) => recognizedItems.filter((item) => item.category === category)
  const tops = byCategory('Tops')
  const bottoms = byCategory('Bottoms')
  const dresses = byCategory('Dresses')
  const shoes = byCategory('Shoes')
  const outerwear = byCategory('Outerwear')
  const bags = byCategory('Bags')
  const accessories = byCategory('Accessories')

  const bases = []
  if (tops.length && bottoms.length) {
    if (shoes.length) {
      tops.forEach((top) => bottoms.forEach((bottom) => shoes.forEach((shoe) => {
        bases.push([top, bottom, shoe])
      })))
    } else {
      tops.forEach((top) => bottoms.forEach((bottom) => {
        bases.push([top, bottom])
      }))
    }
  }
  if (dresses.length) {
    if (shoes.length) {
      dresses.forEach((dress) => shoes.forEach((shoe) => bases.push([dress, shoe])))
    } else if (outerwear.length || bags.length || accessories.length) {
      dresses.forEach((dress) => bases.push([dress]))
    }
  }

  if (!bases.length) return null

  const optionalCategories = [outerwear, bags, accessories]
  const scoreOutfit = (pieces) => {
    const uniquePieces = [...new Map(pieces.map((item) => [item.id, item])).values()]
    const colour = calculateColourPoints(uniquePieces)
    const pattern = calculatePatternPoints(uniquePieces)
    const style = calculateStylePoints(uniquePieces)
    const occasionFit = preferencePoints(uniquePieces, 'occasion', occasion, 15)
    const seasonFit = preferencePoints(uniquePieces, 'season', season, 10)
    const completenessBonus = uniquePieces.some((item) => item.category === 'Shoes') ? 30 : 25
    const attributeClarity = uniquePieces.reduce((sum, item) => (
      sum
      + (knownValue(item.colour) ? 2 : 0)
      + (knownValue(item.pattern) ? 1 : 0)
      + (knownValue(item.style) ? 1 : 0)
    ), 0)
    const score = Math.min(
      100,
      completenessBonus + colour.points + pattern.points + style.points + occasionFit.points + seasonFit.points + attributeClarity,
    )
    const reasons = [
      colour.reason,
      pattern.reason,
      style.reason,
      occasionFit.reason,
      seasonFit.reason,
    ].filter(Boolean)
    const displayLabels = uniquePieces.map((piece) => piece.stylistLabel || piece.name)
    const headline = `Your Best Outfit: ${displayLabels.join(' + ')}`
    const pieceOccasions = [...new Set(uniquePieces.map((item) => normalize(knownValue(item.occasion))).filter(Boolean))]
    const outfitOccasion = occasion || (pieceOccasions.length === 1 ? uniquePieces.find((item) => knownValue(item.occasion))?.occasion : '')

    return {
      id: uniquePieces.map((item) => item.id).sort().join(':'),
      itemIds: uniquePieces.map((item) => item.id),
      pieces: uniquePieces,
      isComplete: true,
      missingCategories: [],
      occasion: outfitOccasion || '',
      score,
      reasons: reasons.length ? reasons : ['Strongest overall visual compatibility among your uploaded items'],
      headline,
      name: headline,
      explanation: buildStylistExplanation(uniquePieces, colour, pattern, style, occasionFit, seasonFit),
      comparedCount: 0,
    }
  }

  const candidateOutfits = new Map()
  bases.forEach((base) => {
    const optionalOptions = optionalCategories.reduce((combinations, categoryItems) => {
      const available = categoryItems.filter((item) => !base.some((piece) => piece.id === item.id))
      if (!available.length) return combinations
      const ranked = available
        .map((item) => ({ item, score: scoreOutfit([...base, item]).score }))
        .sort((first, second) => second.score - first.score || first.item.id.localeCompare(second.item.id))
      const topCandidate = ranked[0]?.item
      if (!topCandidate) return combinations
      return combinations.flatMap((combination) => [combination, [...combination, topCandidate]])
    }, [[]])

    optionalOptions.forEach((optionals) => {
      const outfit = scoreOutfit([...base, ...optionals])
      if (outfit.pieces.length < 2) return
      if (focusIds.size && !outfit.itemIds.some((id) => focusIds.has(id))) return
      if (!candidateOutfits.has(outfit.id)) candidateOutfits.set(outfit.id, outfit)
    })
  })

  const ranked = [...candidateOutfits.values()].sort(
    (first, second) => second.score - first.score || first.id.localeCompare(second.id),
  )
  const best = ranked[0]
  if (!best) return null
  return {
    ...best,
    comparedCount: ranked.length,
  }
}
