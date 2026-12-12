import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MongoClient } from 'mongodb'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_UPLOADS_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'closetly-uploads')
  : path.join(__dirname, 'uploads')
const CATALOG_SEED_PATH = path.join(__dirname, 'catalog-seed.json')
const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/'
const DEFAULT_DB_NAME = 'closetly_plus'
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000

function resolveDbName(mongodbUri, explicitDbName) {
  if (explicitDbName) return explicitDbName
  try {
    const pathname = new URL(mongodbUri).pathname.replace(/^\/+|\/+$/g, '')
    if (pathname) return decodeURIComponent(pathname)
  } catch {
    // fall back to default database name when URI cannot be parsed
  }
  return process.env.MONGODB_DB_NAME || DEFAULT_DB_NAME
}

const createStoreError = (message, code, status = 400) => Object.assign(new Error(message), { code, status })
const hashPassword = (password) => bcrypt.hashSync(String(password), 10)
const verifyPassword = (password, hash) => {
  try { return bcrypt.compareSync(String(password), String(hash || '')) } catch { return false }
}
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex')
const nowIso = () => new Date().toISOString()
const id = () => crypto.randomUUID()

const mapUser = (row) => row && ({
  id: row._id, name: row.name, email: row.email, phone: row.phone || '',
  gender: row.gender || 'Prefer not to say', dateOfBirth: row.dateOfBirth || '',
  avatarUrl: row.avatarUrl || '', role: row.role, createdAt: row.createdAt,
})
const mapProduct = (row) => row && ({
  id: row._id, name: row.name, description: row.description, price: Number(row.price),
  gender: row.gender || 'Women', category: row.category, sizes: row.sizes || [],
  stock: Number(row.stock), isAvailable: Boolean(row.isAvailable), imageUrl: row.imageUrl,
  createdAt: row.createdAt, updatedAt: row.updatedAt,
})
const mapAddress = (row) => row && ({
  id: row._id, userId: row.userId, label: row.label || 'Home', fullName: row.fullName,
  phone: row.phone, street: row.street, city: row.city, state: row.state,
  postalCode: row.postalCode, country: row.country || 'India', isDefault: Boolean(row.isDefault),
  createdAt: row.createdAt, updatedAt: row.updatedAt,
})

const CATEGORY_ALIASES = [
  ['Long Tops', /\blong\s+tops?\b|\btunics?\b/i], ['Crop Tops', /\bcrop\s+tops?\b|\bcropped\s+tops?\b|\bcrop\b/i],
  ['Short Skirts', /\bshort\s+skirts?\b|\bmini\s+skirts?\b/i], ['Long Skirts', /\blong\s+skirts?\b|\bmaxi\s+skirts?\b/i],
  ['Skirts', /\bskirts?\b/i], ['T-shirts', /\bt[\s-]?shirts?\b|\btees?\b/i], ['Shirts', /\bshirts?\b|\bbutton[\s-]?downs?\b/i],
  ['Tops', /\btops?\b|\bblouses?\b|\bsweaters?\b|\bknitwear\b|\bknits?\b/i], ['Jeans', /\bjeans?\b|\bdenim\b/i],
  ['Bottoms', /\bbottoms?\b|\bpants?\b|\btrousers?\b|\bshorts?\b/i], ['Dresses', /\bdresses?\b|\bgowns?\b/i],
  ['Sandals', /\bsandals?\b|\bflip[\s-]?flops?\b|\bslides?\b/i], ['Shoes', /\bshoes?\b|\bheels?\b|\bsneakers?\b|\bflats?\b|\bboots?\b|\bslingbacks?\b|\bderb(?:y|ies)\b/i],
  ['Necklaces', /\bnecklaces?\b|\bpendants?\b|\bchains?\b/i], ['Bracelets', /\bbracelets?\b|\bbangles?\b/i],
  ['Earrings', /\bearrings?\b|\bstuds?\b/i], ['Watches', /\bwatch(?:es)?\b/i], ['Belts', /\bbelts?\b/i],
  ['Jackets', /\bjackets?\b|\bblazers?\b/i], ['Bags', /\bbags?\b|\bhandbags?\b|\btotes?\b|\bclutches?\b/i],
  ['Accessories', /\baccessor(?:y|ies)\b|\bjewell?ery\b|\bscar(?:f|ves)\b/i], ['Outerwear', /\bouterwear\b|\bcoats?\b/i],
]

export function parseProductSearchQuery(rawQuery) {
  let text = String(rawQuery || '').trim().replace(/['’]s\b/gi, '').replace(/['’](?=\s|$)/g, '')
  if (!text) return { gender: '', category: '', keywords: [] }
  let gender = ''
  const extra = []
  const genderPatterns = [
    [/\b(?:girls['’]?|girl(?:['’]s)?)\b/i, 'Women', 'girl'],
    [/\b(?:boys['’]?|boy(?:['’]s)?)\b/i, 'Men', 'boy'],
    [/\b(?:women(?:['’]s|s)?|woman|female|ladies)\b/i, 'Women', ''],
    [/\b(?:men(?:['’]s|s)?|man|male)\b/i, 'Men', ''], [/\bunisex\b/i, 'Unisex', ''],
  ]
  for (const [pattern, value, keyword] of genderPatterns) {
    if (pattern.test(text)) { gender = value; if (keyword) extra.push(keyword); text = text.replace(pattern, ' '); break }
  }
  let category = ''
  for (const [name, pattern] of CATEGORY_ALIASES) {
    if (pattern.test(text)) { category = name; text = text.replace(new RegExp(pattern.source, 'gi'), ' '); break }
  }
  const stop = new Set(['for', 'in', 'with', 'and', 'the', 'of', 'a', 'an', 'on', 'to'])
  const keywords = [...extra, ...text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word && !stop.has(word))]
  return { gender, category, keywords }
}

export function allowedGendersForUser(gender) {
  if (gender === 'Women') return ['Women', 'Unisex']
  if (gender === 'Men') return ['Men', 'Unisex']
  return null
}

export function createStore({
  mongodbUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI,
  dbName,
  uploadsDir = DEFAULT_UPLOADS_DIR,
  adminEmail = process.env.ADMIN_EMAIL || 'admin@closetlyplus.com',
  adminPassword = process.env.ADMIN_PASSWORD || 'ClosetlyAdmin2026!',
  seedInitialProducts = true,
} = {}) {
  fs.mkdirSync(uploadsDir, { recursive: true })
  const client = new MongoClient(mongodbUri, { serverSelectionTimeoutMS: 8000, maxPoolSize: 5 })
  let db
  let closed = false
  const resolvedDbName = resolveDbName(mongodbUri, dbName)
  const ready = (async () => {
    await client.connect()
    db = client.db(resolvedDbName)
    const collections = ['users', 'sessions', 'password_resets', 'products', 'wishlist_items', 'cart_items', 'orders', 'user_addresses', 'contact_messages', 'app_meta']
    const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((collection) => collection.name))
    for (const name of collections) if (!existing.has(name)) await db.createCollection(name)
    await Promise.all([
      db.collection('users').createIndex({ email: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('password_resets').createIndex({ userId: 1, tokenHash: 1 }),
      db.collection('cart_items').createIndex({ userId: 1, productId: 1, size: 1 }, { unique: true }),
      db.collection('wishlist_items').createIndex({ userId: 1, productId: 1 }, { unique: true }),
      db.collection('orders').createIndex({ userId: 1, createdAt: -1 }),
      db.collection('user_addresses').createIndex({ userId: 1, isDefault: -1, createdAt: -1 }),
    ])
    const users = db.collection('users')
    if (!(await users.findOne({ role: 'admin' })) && adminEmail && adminPassword) {
      const email = String(adminEmail).trim().toLowerCase()
      if (!(await users.findOne({ email }))) await users.insertOne({ _id: id(), name: 'Closetly Admin', email, passwordHash: hashPassword(adminPassword), gender: 'Prefer not to say', role: 'admin', createdAt: nowIso(), phone: '', dateOfBirth: '', avatarUrl: '' })
    }
    if (seedInitialProducts && !(await db.collection('app_meta').findOne({ _id: 'initial_catalogue_v4_320_seeded' }))) {
      let products
      try { products = JSON.parse(fs.readFileSync(CATALOG_SEED_PATH, 'utf8')) } catch { products = [] }
      const collection = db.collection('products')
      const existingNames = new Set((await collection.find({}, { projection: { name: 1 } }).toArray()).map((row) => row.name))
      const now = nowIso()
      const toInsert = products
        .filter((product) => !existingNames.has(product.name))
        .map((product) => ({ _id: id(), ...product, createdAt: now, updatedAt: now }))
      if (toInsert.length) {
        await collection.insertMany(toInsert, { ordered: false })
      }
      await db.collection('app_meta').updateOne({ _id: 'initial_catalogue_v4_320_seeded' }, { $set: { value: '1' } }, { upsert: true })
    }
  })()
  const c = (name) => db.collection(name)
  const getProduct = async (productId) => mapProduct(await c('products').findOne({ _id: String(productId) }))
  const getCart = async (userId) => {
    const rows = await c('cart_items').find({ userId }).sort({ createdAt: 1 }).toArray()
    const items = []
    for (const row of rows) {
      const product = await getProduct(row.productId)
      if (!product) continue
      items.push({ id: row._id, productId: row.productId, size: row.size, quantity: row.quantity,
        product: { id: product.id, name: product.name, price: product.price, category: product.category, stock: product.stock, isAvailable: product.isAvailable, imageUrl: product.imageUrl },
        lineTotal: Number((product.price * row.quantity).toFixed(2)) })
    }
    return { items, subtotal: Number(items.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2)), totalCount: items.reduce((sum, item) => sum + item.quantity, 0) }
  }
  const listAddresses = async (userId) => (await c('user_addresses').find({ userId }).sort({ isDefault: -1, createdAt: -1 }).toArray()).map(mapAddress)
  const listOrders = async (userId) => (await c('orders').find({ userId }).sort({ createdAt: -1 }).toArray()).map((order) => ({
    id: order._id, totalAmount: order.totalAmount, status: order.status, paymentStatus: order.paymentStatus || (order.status === 'Cancelled' ? 'Cancelled' : order.status === 'Delivered' ? 'Paid' : 'Pending'),
    shippingName: order.shippingName, shippingAddress: order.shippingAddress, createdAt: order.createdAt, updatedAt: order.updatedAt || order.createdAt, items: order.items || [],
  }))
  const listAllOrders = async () => {
    const orders = await c('orders').find().sort({ createdAt: -1 }).toArray()
    return Promise.all(orders.map(async (order) => {
      const user = await c('users').findOne({ _id: order.userId })
      return { id: order._id, userId: order.userId, customerName: user?.name || '', customerEmail: user?.email || '', totalAmount: order.totalAmount, status: order.status,
        paymentStatus: order.paymentStatus || (order.status === 'Cancelled' ? 'Cancelled' : order.status === 'Delivered' ? 'Paid' : 'Pending'),
        shippingName: order.shippingName, shippingAddress: order.shippingAddress, createdAt: order.createdAt, updatedAt: order.updatedAt || order.createdAt, items: order.items || [] }
    }))
  }

  const methods = {
    async registerUser({ name, email, password, gender = 'Prefer not to say' }) {
      const cleanEmail = String(email || '').trim().toLowerCase(), cleanName = String(name || '').trim()
      if (!cleanName || !cleanEmail || !password) throw createStoreError('Name, email, and password are required.', 'VALIDATION_ERROR')
      const existing = await c('users').findOne({ email: cleanEmail })
      if (existing) throw createStoreError(existing.role === 'admin' ? 'This email is already registered as an Administrator account. Use Admin Sign In, or register as a Customer with a different email.' : 'An account with this email already exists. Please sign in.', 'EMAIL_EXISTS', 409)
      const user = { _id: id(), name: cleanName, email: cleanEmail, gender: ['Women', 'Men', 'Prefer not to say'].includes(gender) ? gender : 'Prefer not to say', role: 'user', createdAt: nowIso(), phone: '', dateOfBirth: '', avatarUrl: '' }
      await c('users').insertOne({ ...user, passwordHash: hashPassword(password) })
      return mapUser(user)
    },
    async registerAdmin({ name, email, password }) {
      const cleanEmail = String(email || '').trim().toLowerCase(), cleanName = String(name || '').trim()
      if (!cleanName || !cleanEmail || !password) throw createStoreError('Full name, email, and password are required.', 'VALIDATION_ERROR')
      const existing = await c('users').findOne({ email: cleanEmail })
      if (existing) throw createStoreError(existing.role === 'user' ? 'This email is already registered as a Customer User account. Use a separate email address to create an Admin account.' : 'An admin account with this email already exists. Please sign in on Admin Sign In.', 'EMAIL_EXISTS', 409)
      const user = { _id: id(), name: cleanName, email: cleanEmail, gender: 'Prefer not to say', role: 'admin', createdAt: nowIso(), phone: '', dateOfBirth: '', avatarUrl: '' }
      await c('users').insertOne({ ...user, passwordHash: hashPassword(password) }); return mapUser(user)
    },
    async updateUserProfile(userId, { name, gender, phone, dateOfBirth }) {
      const row = await c('users').findOne({ _id: userId }); if (!row) throw createStoreError('User account not found.', 'NOT_FOUND', 404)
      const nextName = String(name ?? row.name).trim()
      if (!nextName || nextName.length < 2) throw createStoreError('Name must be at least 2 characters.', 'VALIDATION_ERROR')
      await c('users').updateOne({ _id: userId }, { $set: { name: nextName, gender: gender && ['Women', 'Men', 'Prefer not to say'].includes(gender) ? gender : row.gender, phone: phone !== undefined ? String(phone || '').trim() : row.phone || '', dateOfBirth: dateOfBirth !== undefined ? String(dateOfBirth || '').trim() : row.dateOfBirth || '' } })
      return mapUser(await c('users').findOne({ _id: userId }))
    },
    async updateUserAvatar(userId, avatarUrl = '') {
      const row = await c('users').findOne({ _id: userId }); if (!row) throw createStoreError('User account not found.', 'NOT_FOUND', 404)
      await c('users').updateOne({ _id: userId }, { $set: { avatarUrl: String(avatarUrl || '').trim() } })
      return { user: mapUser(await c('users').findOne({ _id: userId })), previousAvatarUrl: row.avatarUrl || '' }
    },
    async listAddresses(userId) { return listAddresses(userId) },
    async createAddress(userId, data) {
      const clean = Object.fromEntries(['fullName', 'phone', 'street', 'city', 'state', 'postalCode'].map((key) => [key, String(data[key] || '').trim()]))
      if (Object.values(clean).some((value) => !value)) throw createStoreError('Please complete all required delivery address fields.', 'VALIDATION_ERROR')
      const count = await c('user_addresses').countDocuments({ userId }), isDefault = Boolean(data.isDefault) || count === 0, now = nowIso()
      if (isDefault) await c('user_addresses').updateMany({ userId }, { $set: { isDefault: false } })
      const address = { _id: id(), userId, ...clean, label: String(data.label || 'Home').trim() || 'Home', country: String(data.country || 'India').trim() || 'India', isDefault, createdAt: now, updatedAt: now }
      await c('user_addresses').insertOne(address); return { address: mapAddress(address), addresses: await listAddresses(userId) }
    },
    async updateAddress(userId, addressId, data) {
      const collection = c('user_addresses'), existing = await collection.findOne({ _id: addressId, userId })
      if (!existing) throw createStoreError('Delivery address not found.', 'NOT_FOUND', 404)
      const next = Object.fromEntries(['fullName', 'phone', 'street', 'city', 'state', 'postalCode'].map((key) => [key, String(data[key] ?? existing[key]).trim()]))
      if (Object.values(next).some((value) => !value)) throw createStoreError('Please complete all required delivery address fields.', 'VALIDATION_ERROR')
      const isDefault = data.isDefault === undefined ? existing.isDefault : Boolean(data.isDefault)
      if (isDefault) await collection.updateMany({ userId }, { $set: { isDefault: false } })
      const updated = { ...existing, ...next, label: String(data.label ?? existing.label).trim() || 'Home', country: String(data.country ?? existing.country).trim() || 'India', isDefault, updatedAt: nowIso() }
      await collection.updateOne({ _id: addressId, userId }, { $set: updated }); return { address: mapAddress(updated), addresses: await listAddresses(userId) }
    },
    async setDefaultAddress(userId, addressId) {
      const collection = c('user_addresses')
      if (!(await collection.findOne({ _id: addressId, userId }))) throw createStoreError('Delivery address not found.', 'NOT_FOUND', 404)
      await collection.updateMany({ userId }, { $set: { isDefault: false } }); await collection.updateOne({ _id: addressId, userId }, { $set: { isDefault: true, updatedAt: nowIso() } })
      return listAddresses(userId)
    },
    async deleteAddress(userId, addressId) {
      const collection = c('user_addresses'), existing = await collection.findOne({ _id: addressId, userId })
      if (!existing) throw createStoreError('Delivery address not found.', 'NOT_FOUND', 404)
      await collection.deleteOne({ _id: addressId, userId })
      if (existing.isDefault) { const next = await collection.find({ userId }).sort({ createdAt: -1 }).limit(1).next(); if (next) await collection.updateOne({ _id: next._id }, { $set: { isDefault: true } }) }
      return listAddresses(userId)
    },
    async listUsers({ includeSystemAndTest = false } = {}) {
      const rows = (await c('users').find({}, { projection: { passwordHash: 0 } }).sort({ createdAt: -1 }).toArray()).map(mapUser)
      if (includeSystemAndTest) return rows
      return rows.filter((row) => !/@(example\.(com|org|net)|test\.com|localhost|invalid)$/i.test(row.email) && !/^(e2e[._-]|bench[._-]|shopper-|verify\.admin\.|dummy|fakeadmin|testuser|test-shopper)/i.test(row.email.split('@')[0]) && !/^(e2e user|bench user|test shopper|closetly admin|fake admin|dummy user|vision user)$/i.test(row.name.toLowerCase()) && row.email !== String(adminEmail || '').trim().toLowerCase())
    },
    async setUserRoleById(userId, nextRole, actingAdminId = '') {
      if (!['user', 'admin'].includes(nextRole)) throw createStoreError('Invalid role specified.', 'VALIDATION_ERROR')
      const users = c('users'), row = await users.findOne({ _id: userId }); if (!row) throw createStoreError('Account not found.', 'NOT_FOUND', 404)
      if (actingAdminId && row._id === actingAdminId && nextRole !== 'admin') throw createStoreError('You cannot remove administrator access from your own currently signed-in account.', 'FORBIDDEN')
      if (row.role !== nextRole) { await users.updateOne({ _id: row._id }, { $set: { role: nextRole } }); await c('sessions').deleteMany({ userId: row._id }) }
      return mapUser({ ...row, role: nextRole })
    },
    async promoteUserToAdminByEmail(email) {
      const cleanEmail = String(email || '').trim().toLowerCase(); if (!cleanEmail) throw createStoreError('Enter the email address of the account to promote.', 'VALIDATION_ERROR')
      const users = c('users'), row = await users.findOne({ email: cleanEmail })
      if (!row) throw createStoreError(`No existing account found with email "${cleanEmail}".`, 'NOT_FOUND', 404)
      if (row.role === 'admin') return { user: mapUser(row), previousRole: 'admin', alreadyAdmin: true }
      await users.updateOne({ _id: row._id }, { $set: { role: 'admin' } }); await c('sessions').deleteMany({ userId: row._id })
      return { user: mapUser({ ...row, role: 'admin' }), previousRole: row.role, alreadyAdmin: false }
    },
    async authenticateUser({ email, password }) {
      const row = await c('users').findOne({ email: String(email || '').trim().toLowerCase() })
      if (!row || !verifyPassword(password, row.passwordHash)) throw createStoreError('Invalid email or password.', 'INVALID_CREDENTIALS', 401)
      return mapUser(row)
    },
    async requestPasswordReset({ email, portalRole = 'user' }) {
      const cleanEmail = String(email || '').trim().toLowerCase(); if (!cleanEmail) throw createStoreError('Enter your registered email address.', 'VALIDATION_ERROR')
      const row = await c('users').findOne({ email: cleanEmail })
      if (!row) throw createStoreError(portalRole === 'admin' ? 'No administrator account found with this email.' : 'No user account found with this email.', 'NOT_FOUND', 404)
      if ((portalRole === 'admin') !== (row.role === 'admin')) throw createStoreError(portalRole === 'admin' ? 'This email belongs to a customer account. Use User Sign In to reset it.' : 'Use the Admin Sign In portal to reset administrator passwords.', 'ROLE_MISMATCH', 403)
      const code = String(crypto.randomInt(100000, 1000000)), createdAt = nowIso(), expiresAt = new Date(Date.now() + 900000).toISOString()
      await c('password_resets').updateMany({ userId: row._id, usedAt: null }, { $set: { usedAt: createdAt } })
      await c('password_resets').insertOne({ _id: id(), userId: row._id, tokenHash: hashToken(code), expiresAt, usedAt: null, createdAt })
      return { email: row.email, expiresAt, resetCode: code }
    },
    async resetPassword({ email, code, newPassword, portalRole = 'user' }) {
      const cleanEmail = String(email || '').trim().toLowerCase()
      if (!cleanEmail || !String(code || '').trim() || !newPassword || String(newPassword).length < 6) throw createStoreError('Enter your email, reset code, and a new password (at least 6 characters).', 'VALIDATION_ERROR')
      const user = await c('users').findOne({ email: cleanEmail })
      if (!user) throw createStoreError('Invalid email or reset code.', 'INVALID_RESET_CODE')
      if ((portalRole === 'admin') !== (user.role === 'admin')) throw createStoreError('This account does not match the selected sign-in portal.', 'ROLE_MISMATCH', 403)
      const reset = await c('password_resets').find({ userId: user._id, tokenHash: hashToken(code), usedAt: null }).sort({ createdAt: -1 }).limit(1).next()
      if (!reset || Date.parse(reset.expiresAt) <= Date.now()) throw createStoreError('Invalid or expired password reset code.', 'INVALID_RESET_CODE')
      await c('users').updateOne({ _id: user._id }, { $set: { passwordHash: hashPassword(newPassword) } })
      await c('password_resets').updateOne({ _id: reset._id }, { $set: { usedAt: nowIso() } }); await c('sessions').deleteMany({ userId: user._id })
      return mapUser(user)
    },
    async createSession(userId) {
      const token = crypto.randomBytes(32).toString('hex'), createdAt = nowIso(), expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString()
      await c('sessions').insertOne({ _id: id(), tokenHash: hashToken(token), userId, expiresAt, createdAt }); return { token, expiresAt }
    },
    async getUserBySessionToken(token) {
      if (!token) return null
      const sessions = c('sessions'), session = await sessions.findOne({ tokenHash: hashToken(token) })
      if (!session) return null
      if (Date.parse(session.expiresAt) <= Date.now()) { await sessions.deleteOne({ _id: session._id }); return null }
      return mapUser(await c('users').findOne({ _id: session.userId }))
    },
    async deleteSession(token) { if (token) await c('sessions').deleteOne({ tokenHash: hashToken(token) }) },
    async listProducts({ includeUnavailable = false, category = '', gender = '', allowedGenders = null, search = '', sort = 'newest' } = {}) {
      const parsed = parseProductSearchQuery(search), effectiveGender = gender && parsed.gender && gender !== parsed.gender ? '__MISMATCH__' : gender || parsed.gender
      const effectiveCategory = category && parsed.category && category !== parsed.category ? '__MISMATCH__' : category || parsed.category
      if (effectiveGender === '__MISMATCH__' || effectiveCategory === '__MISMATCH__' || (effectiveGender && Array.isArray(allowedGenders) && !allowedGenders.includes(effectiveGender))) return []
      const filter = {}
      if (!includeUnavailable) filter.isAvailable = true
      if (effectiveGender) filter.gender = effectiveGender
      else if (Array.isArray(allowedGenders) && allowedGenders.length) filter.gender = { $in: allowedGenders }
      if (effectiveCategory) filter.category = effectiveCategory === 'Bottoms' || effectiveCategory === 'Pants' ? { $in: ['Bottoms', 'Pants'] } : effectiveCategory === 'Skirts' ? { $in: ['Short Skirts', 'Long Skirts'] } : effectiveCategory === 'Tops' ? { $in: ['Tops', 'Long Tops', 'Crop Tops'] } : effectiveCategory
      if (parsed.keywords.length) filter.$and = parsed.keywords.map((word) => ({ $or: ['name', 'description', 'category', 'gender'].map((field) => ({ [field]: { $regex: word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } })) }))
      const rows = await c('products').find(filter).toArray()
      if (sort === 'price_asc') rows.sort((a, b) => a.price - b.price || b.createdAt.localeCompare(a.createdAt))
      else if (sort === 'price_desc') rows.sort((a, b) => b.price - a.price || b.createdAt.localeCompare(a.createdAt))
      else if (sort === 'popularity') {
        for (const row of rows) {
          const [ordered, wished] = await Promise.all([c('orders').aggregate([{ $unwind: '$items' }, { $match: { 'items.productId': row._id } }, { $group: { _id: null, qty: { $sum: '$items.quantity' } } }]).next(), c('wishlist_items').countDocuments({ productId: row._id })])
          row.popularity = (ordered?.qty || 0) * 5 + wished * 2 + row.stock
        }
        rows.sort((a, b) => b.popularity - a.popularity || b.createdAt.localeCompare(a.createdAt))
      } else rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      return rows.map(mapProduct)
    },
    async getProduct(productId) { return getProduct(productId) },
    async createProduct(data) {
      const now = nowIso(), product = { _id: id(), ...data, price: Number(data.price), stock: Number(data.stock), sizes: data.sizes || [], isAvailable: data.isAvailable !== false, createdAt: now, updatedAt: now }
      await c('products').insertOne(product); return mapProduct(product)
    },
    async updateProduct(productId, updates) {
      const existing = await getProduct(productId); if (!existing) throw createStoreError('Product not found.', 'NOT_FOUND', 404)
      const next = { ...existing, ...updates, id: undefined, price: Number(updates.price ?? existing.price), stock: Number(updates.stock ?? existing.stock), updatedAt: nowIso() }; delete next.id
      await c('products').updateOne({ _id: productId }, { $set: next }); return getProduct(productId)
    },
    async deleteProduct(productId) {
      const existing = await getProduct(productId); if (!existing) throw createStoreError('Product not found.', 'NOT_FOUND', 404)
      await c('products').deleteOne({ _id: productId }); await c('cart_items').deleteMany({ productId }); await c('wishlist_items').deleteMany({ productId }); return existing
    },
    async getCart(userId) { return getCart(userId) },
    async addToCart(userId, { productId, size, quantity = 1 }) {
      const product = await getProduct(productId)
      if (!product || !product.isAvailable) throw createStoreError('This product is currently unavailable.', 'PRODUCT_UNAVAILABLE', 404)
      if (product.stock <= 0) throw createStoreError('This product is currently out of stock.', 'OUT_OF_STOCK')
      if (!product.sizes.includes(size)) throw createStoreError(`Please select an available size (${product.sizes.join(', ')}).`, 'INVALID_SIZE')
      const qty = Number(quantity); if (!Number.isInteger(qty) || qty < 1) throw createStoreError('Quantity must be at least 1.', 'INVALID_QUANTITY')
      const collection = c('cart_items'), existing = await collection.findOne({ userId, productId, size }), next = (existing?.quantity || 0) + qty
      if (next > product.stock) throw createStoreError(`Only ${product.stock} left in stock for ${product.name}.`, 'INSUFFICIENT_STOCK')
      if (existing) await collection.updateOne({ _id: existing._id }, { $set: { quantity: next, updatedAt: nowIso() } })
      else await collection.insertOne({ _id: id(), userId, productId, size, quantity: next, createdAt: nowIso(), updatedAt: nowIso() })
      return getCart(userId)
    },
    async updateCartItem(userId, itemId, quantity) {
      const collection = c('cart_items'), existing = await collection.findOne({ _id: itemId, userId })
      if (!existing) throw createStoreError('Cart item not found.', 'NOT_FOUND', 404)
      const qty = Number(quantity); if (!Number.isInteger(qty) || qty < 0) throw createStoreError('Quantity must be a whole number.', 'INVALID_QUANTITY')
      if (!qty) await collection.deleteOne({ _id: itemId, userId })
      else {
        const product = await getProduct(existing.productId)
        if (!product || !product.isAvailable) throw createStoreError('This product is no longer available.', 'PRODUCT_UNAVAILABLE')
        if (qty > product.stock) throw createStoreError(`Only ${product.stock} left in stock for ${product.name}.`, 'INSUFFICIENT_STOCK')
        await collection.updateOne({ _id: itemId, userId }, { $set: { quantity: qty, updatedAt: nowIso() } })
      }
      return getCart(userId)
    },
    async removeCartItem(userId, itemId) {
      const result = await c('cart_items').deleteOne({ _id: itemId, userId }); if (!result.deletedCount) throw createStoreError('Cart item not found.', 'NOT_FOUND', 404)
      return getCart(userId)
    },
    async getWishlist(userId) {
      const rows = await c('wishlist_items').find({ userId }).sort({ createdAt: -1 }).toArray(), output = []
      for (const row of rows) { const product = await getProduct(row.productId); if (product) output.push({ ...product, wishlistId: row._id, wishlistedAt: row.createdAt }) }
      return output
    },
    async addToWishlist(userId, productId) {
      const product = await getProduct(productId); if (!product || !product.isAvailable) throw createStoreError('This product is currently unavailable.', 'PRODUCT_UNAVAILABLE', 404)
      await c('wishlist_items').updateOne({ userId, productId }, { $setOnInsert: { _id: id(), userId, productId, createdAt: nowIso() } }, { upsert: true })
      return methods.getWishlist(userId)
    },
    async removeFromWishlist(userId, productId) { await c('wishlist_items').deleteOne({ userId, productId }); return methods.getWishlist(userId) },
    async createOrder(userId, { shippingName, shippingAddress }) {
      const cleanName = String(shippingName || '').trim(), cleanAddress = String(shippingAddress || '').trim()
      if (!cleanName || !cleanAddress) throw createStoreError('Recipient name and delivery address are required to place an order.', 'VALIDATION_ERROR')
      const cart = await c('cart_items').find({ userId }).toArray()
      if (!cart.length) throw createStoreError('Your shopping bag is empty.', 'EMPTY_CART')
      const items = []; let totalAmount = 0
      for (const row of cart) {
        const product = await getProduct(row.productId)
        if (!product || !product.isAvailable) throw createStoreError(`${product?.name || 'A product'} is no longer available.`, 'PRODUCT_UNAVAILABLE')
        if (row.quantity > product.stock) throw createStoreError(`Only ${product.stock} of ${product.name} remain in stock.`, 'INSUFFICIENT_STOCK')
        const result = await c('products').updateOne({ _id: product.id, stock: { $gte: row.quantity }, isAvailable: true }, { $inc: { stock: -row.quantity }, $set: { updatedAt: nowIso() } })
        if (!result.modifiedCount) {
          for (const item of items) await c('products').updateOne({ _id: item.productId }, { $inc: { stock: item.quantity } })
          throw createStoreError(`Only ${product.stock} of ${product.name} remain in stock.`, 'INSUFFICIENT_STOCK')
        }
        totalAmount += product.price * row.quantity
        items.push({ id: id(), productId: product.id, productName: product.name, productImageUrl: product.imageUrl, size: row.size, quantity: row.quantity, unitPrice: product.price })
      }
      const createdAt = nowIso(), order = { _id: id(), userId, totalAmount: Number(totalAmount.toFixed(2)), status: 'Confirmed', paymentStatus: 'Pending', shippingName: cleanName, shippingAddress: cleanAddress, createdAt, updatedAt: createdAt, items }
      try { await c('orders').insertOne(order); await c('cart_items').deleteMany({ userId }) } catch (error) {
        for (const item of items) await c('products').updateOne({ _id: item.productId }, { $inc: { stock: item.quantity } })
        throw error
      }
      return { id: order._id, totalAmount: order.totalAmount, status: order.status, paymentStatus: order.paymentStatus, shippingName: order.shippingName, shippingAddress: order.shippingAddress, createdAt, updatedAt: createdAt, items }
    },
    async listOrders(userId) { return listOrders(userId) },
    async cancelOrder(userId, orderId) {
      const orders = c('orders'), order = await orders.findOne({ _id: orderId, userId })
      if (!order) throw createStoreError('Order not found.', 'NOT_FOUND', 404)
      if (!['Confirmed', 'Processing'].includes(order.status)) throw createStoreError(`Orders in "${order.status}" status can no longer be cancelled.`, 'ORDER_NOT_CANCELLABLE')
      const now = nowIso()
      for (const item of order.items || []) if (item.productId) await c('products').updateOne({ _id: item.productId }, { $inc: { stock: item.quantity }, $set: { updatedAt: now } })
      await orders.updateOne({ _id: orderId, userId, status: order.status }, { $set: { status: 'Cancelled', paymentStatus: 'Cancelled', updatedAt: now } })
      return (await listOrders(userId)).find((item) => item.id === orderId)
    },
    async reorderOrder(userId, orderId) {
      const order = await c('orders').findOne({ _id: orderId, userId }); if (!order) throw createStoreError('Order not found.', 'NOT_FOUND', 404)
      let addedCount = 0; const skippedItems = []
      for (const item of order.items || []) {
        const product = item.productId ? await getProduct(item.productId) : null
        if (!product || !product.isAvailable || product.stock <= 0) { skippedItems.push(item.productName); continue }
        const size = product.sizes.includes(item.size) ? item.size : product.sizes[0]
        const cartLine = await c('cart_items').findOne({ userId, productId: product.id, size }), qty = Math.min(item.quantity || 1, Math.max(0, product.stock - (cartLine?.quantity || 0)))
        if (!size || qty <= 0) { skippedItems.push(item.productName); continue }
        await methods.addToCart(userId, { productId: product.id, size, quantity: qty }); addedCount += qty
      }
      if (!addedCount) throw createStoreError('None of the products from this order are currently available in stock to reorder.', 'REORDER_UNAVAILABLE')
      return { cart: await getCart(userId), addedCount, skippedItems }
    },
    async listAllOrders() { return listAllOrders() },
    async updateOrderStatus(orderId, status) {
      if (!['Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].includes(status)) throw createStoreError('Invalid order status.', 'VALIDATION_ERROR')
      const orders = c('orders'), existing = await orders.findOne({ _id: orderId }); if (!existing) throw createStoreError('Order not found.', 'NOT_FOUND')
      if (status === 'Cancelled' && existing.status !== 'Cancelled') for (const item of existing.items || []) if (item.productId) await c('products').updateOne({ _id: item.productId }, { $inc: { stock: item.quantity }, $set: { updatedAt: nowIso() } })
      const paymentStatus = status === 'Cancelled' ? 'Cancelled' : status === 'Delivered' && (existing.paymentStatus || 'Pending') === 'Pending' ? 'Paid' : existing.paymentStatus || 'Pending'
      await orders.updateOne({ _id: orderId }, { $set: { status, paymentStatus, updatedAt: nowIso() } })
      return (await listAllOrders()).find((order) => order.id === orderId)
    },
    async getContactInfo() {
      const metadata = c('app_meta')
      const read = async (key, fallback = '') => (await metadata.findOne({ _id: key }))?.value ?? fallback
      return { email: await read('contact_email', process.env.CONTACT_EMAIL || 'hello@closetlyplus.com'), phone: await read('contact_phone', process.env.CONTACT_PHONE || ''), address: await read('contact_address', process.env.CONTACT_ADDRESS || '') }
    },
    async updateContactInfo({ email, phone = '', address = '' }) {
      const metadata = c('app_meta')
      for (const [key, value] of Object.entries({ contact_email: String(email || '').trim(), contact_phone: String(phone || '').trim(), contact_address: String(address || '').trim() })) await metadata.updateOne({ _id: key }, { $set: { value } }, { upsert: true })
      return methods.getContactInfo()
    },
    async createContactMessage({ name, email, subject, message }) {
      const entry = { _id: id(), name: String(name).trim(), email: String(email).trim(), subject: String(subject).trim(), message: String(message).trim(), createdAt: nowIso() }
      await c('contact_messages').insertOne(entry); return { id: entry._id, name: entry.name, email: entry.email, subject: entry.subject, message: entry.message, createdAt: entry.createdAt }
    },
    async dropDatabase() { await ready; await db.dropDatabase() },
    async close() { if (closed) return; closed = true; try { await ready } catch { /* ignore failed init on close */ } finally { await client.close() } },
  }
  const wrapped = { uploadsDir, ready, dbName: resolvedDbName }
  for (const [name, method] of Object.entries(methods)) {
    wrapped[name] = (...args) => ready.then(() => method(...args))
  }
  return wrapped
}
