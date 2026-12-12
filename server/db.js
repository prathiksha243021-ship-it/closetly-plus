import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_DB_PATH = path.join(__dirname, 'data', 'closetly.db')
const DEFAULT_UPLOADS_DIR = path.join(__dirname, 'uploads')
const CATALOG_SEED_PATH = path.join(__dirname, 'catalog-seed.json')
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000

const INITIAL_PRODUCTS = [
  {
    name: 'The Sunday Knit',
    description: 'Relaxed crew-neck sweater knitted from soft organic cotton in warm oatmeal. Designed for effortless everyday layering.',
    price: 2499,
    gender: 'Women',
    category: 'Tops',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    stock: 14,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Tailored Wide-Leg Trousers',
    description: 'High-waisted wide-leg trousers cut from a breathable linen-viscose blend in warm sand with crisp front pleats.',
    price: 3499,
    gender: 'Women',
    category: 'Bottoms',
    sizes: ['XS', 'S', 'M', 'L'],
    stock: 10,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Ivory Poplin Shirt',
    description: 'Crisp cotton poplin button-down shirt featuring a structured collar, mother-of-pearl buttons, and tailored cuffs.',
    price: 2799,
    gender: 'Women',
    category: 'Shirts',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    stock: 12,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1485230895905-ec40ba36b9bc?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Noir Bias Slip Dress',
    description: 'Fluid midi slip dress in draped matte satin with delicate shoulder straps and a timeless evening silhouette.',
    price: 4299,
    gender: 'Women',
    category: 'Dresses',
    sizes: ['XS', 'S', 'M', 'L'],
    stock: 8,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1539008835657-9e8e9680c956?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'High-Rise Straight Denim Jeans',
    description: 'Classic straight-leg indigo denim jeans crafted from structured organic cotton with vintage wash detailing.',
    price: 3299,
    gender: 'Women',
    category: 'Jeans',
    sizes: ['26', '27', '28', '29', '30', '32'],
    stock: 11,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1541099649105-f69ad21f3246?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Essential Supima Crew T-Shirt',
    description: 'Heavyweight combed-cotton men’s crew-neck t-shirt in clean optic white with a relaxed modern shoulder line.',
    price: 1299,
    gender: 'Men',
    category: 'T-shirts',
    sizes: ['S', 'M', 'L', 'XL'],
    stock: 18,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Oxford Tailored Men’s Shirt',
    description: 'Breathable organic Oxford cotton button-down shirt for men in crisp sky blue with clean single-needle tailoring.',
    price: 2699,
    gender: 'Men',
    category: 'Shirts',
    sizes: ['S', 'M', 'L', 'XL'],
    stock: 12,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Selvedge Slim Men’s Jeans',
    description: 'Dark indigo selvedge denim jeans for men tailored with a clean tapered leg and subtle stretch comfort.',
    price: 3599,
    gender: 'Men',
    category: 'Jeans',
    sizes: ['30', '32', '34', '36'],
    stock: 9,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1542272604-787c3835535d?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Classic Leather Men’s Derby Shoes',
    description: 'Hand-finished espresso calfskin lace-up derby shoes with cushioned leather insoles for tailored and smart-casual wear.',
    price: 4999,
    gender: 'Men',
    category: 'Shoes',
    sizes: ['40', '41', '42', '43', '44'],
    stock: 7,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1614252369475-531eba835eb1?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Silver Strappy Evening Heels',
    description: 'Metallic silver leather ankle-strap heels with a sculpted slender heel, ideal for evening and monochrome black outfits.',
    price: 4499,
    gender: 'Women',
    category: 'Shoes',
    sizes: ['36', '37', '38', '39', '40'],
    stock: 8,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1543163521-1bf539c55dd2?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Noir Structured Leather Handbag',
    description: 'Sleek black full-grain leather top-handle handbag with subtle silver-tone clasp hardware and detachable crossbody strap.',
    price: 4199,
    gender: 'Women',
    category: 'Bags',
    sizes: ['One Size'],
    stock: 10,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1548036328-c9fa89d128fa?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Sterling Silver Chain Necklace',
    description: 'Minimalist sterling silver curb-link necklace with a mirror finish that elevates monochrome and evening looks.',
    price: 2199,
    gender: 'Unisex',
    category: 'Necklaces',
    sizes: ['One Size'],
    stock: 15,
    isAvailable: true,
    imageUrl: 'https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=900&q=85',
  },
]

const CATEGORY_ALIASES = [
  { category: 'Long Tops', patterns: [/\blong\s+tops?\b/i, /\btunics?\b/i] },
  { category: 'Crop Tops', patterns: [/\bcrop\s+tops?\b/i, /\bcropped\s+tops?\b/i, /\bcrop\b/i] },
  { category: 'Short Skirts', patterns: [/\bshort\s+skirts?\b/i, /\bmini\s+skirts?\b/i] },
  { category: 'Long Skirts', patterns: [/\blong\s+skirts?\b/i, /\bmaxi\s+skirts?\b/i] },
  { category: 'Skirts', patterns: [/\bskirts?\b/i] },
  { category: 'T-shirts', patterns: [/\bt[\s-]?shirts?\b/i, /\btees?\b/i] },
  { category: 'Shirts', patterns: [/\bshirts?\b/i, /\bbutton[\s-]?downs?\b/i] },
  { category: 'Tops', patterns: [/\btops?\b/i, /\bblouses?\b/i, /\bsweaters?\b/i, /\bknitwear\b/i, /\bknits?\b/i] },
  { category: 'Jeans', patterns: [/\bjeans?\b/i, /\bdenim\b/i] },
  { category: 'Bottoms', patterns: [/\bbottoms?\b/i, /\bpants?\b/i, /\btrousers?\b/i, /\bshorts?\b/i] },
  { category: 'Dresses', patterns: [/\bdresses?\b/i, /\bgowns?\b/i] },
  { category: 'Sandals', patterns: [/\bsandals?\b/i, /\bflip[\s-]?flops?\b/i, /\bslides?\b/i] },
  { category: 'Shoes', patterns: [/\bshoes?\b/i, /\bheels?\b/i, /\bsneakers?\b/i, /\bflats?\b/i, /\bboots?\b/i, /\bslingbacks?\b/i, /\bderb(?:y|ies)\b/i] },
  { category: 'Necklaces', patterns: [/\bnecklaces?\b/i, /\bpendants?\b/i, /\bchains?\b/i] },
  { category: 'Bracelets', patterns: [/\bbracelets?\b/i, /\bbangles?\b/i] },
  { category: 'Earrings', patterns: [/\bearrings?\b/i, /\bstuds?\b/i] },
  { category: 'Watches', patterns: [/\bwatch(?:es)?\b/i] },
  { category: 'Belts', patterns: [/\bbelts?\b/i] },
  { category: 'Jackets', patterns: [/\bjackets?\b/i, /\bblazers?\b/i] },
  { category: 'Bags', patterns: [/\bbags?\b/i, /\bhandbags?\b/i, /\btotes?\b/i, /\bclutches?\b/i] },
  { category: 'Accessories', patterns: [/\baccessor(?:y|ies)\b/i, /\bjewell?ery\b/i, /\bscar(?:f|ves)\b/i] },
  { category: 'Outerwear', patterns: [/\bouterwear\b/i, /\bcoats?\b/i] },
]

const STOP_WORDS = new Set(['for', 'in', 'with', 'and', 'the', 'of', 'a', 'an', 'on', 'to'])

export function parseProductSearchQuery(rawQuery) {
  let remaining = String(rawQuery || '').trim().replace(/['’]s\b/gi, '').replace(/['’](?=\s|$)/g, '')
  if (!remaining) return { gender: '', category: '', keywords: [] }

  let inferredGender = ''
  const extraKeywords = []
  if (/\b(?:girls['’]?|girl(?:['’]s)?)\b/i.test(remaining)) {
    inferredGender = 'Women'
    extraKeywords.push('girl')
    remaining = remaining.replace(/\b(?:girls['’]?|girl(?:['’]s)?)\b/gi, ' ')
  } else if (/\b(?:boys['’]?|boy(?:['’]s)?)\b/i.test(remaining)) {
    inferredGender = 'Men'
    extraKeywords.push('boy')
    remaining = remaining.replace(/\b(?:boys['’]?|boy(?:['’]s)?)\b/gi, ' ')
  } else if (/\b(?:women(?:['’]s|s)?|woman|female|ladies)\b/i.test(remaining)) {
    inferredGender = 'Women'
    remaining = remaining.replace(/\b(?:women(?:['’]s|s)?|woman|female|ladies)\b/gi, ' ')
  } else if (/\b(?:men(?:['’]s|s)?|man|male)\b/i.test(remaining)) {
    inferredGender = 'Men'
    remaining = remaining.replace(/\b(?:men(?:['’]s|s)?|man|male)\b/gi, ' ')
  } else if (/\bunisex\b/i.test(remaining)) {
    inferredGender = 'Unisex'
    remaining = remaining.replace(/\bunisex\b/gi, ' ')
  }

  let inferredCategory = ''
  for (const entry of CATEGORY_ALIASES) {
    if (entry.patterns.some((pattern) => pattern.test(remaining))) {
      inferredCategory = entry.category
      for (const pattern of entry.patterns) {
        remaining = remaining.replace(new RegExp(pattern.source, 'gi'), ' ')
      }
      break
    }
  }

  const keywords = [
    ...extraKeywords,
    ...remaining
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .map((token) => token.trim())
      .filter((token) => token && !STOP_WORDS.has(token)),
  ]

  return { gender: inferredGender, category: inferredCategory, keywords }
}

function createStoreError(message, code, status = 400) {
  const error = new Error(message)
  error.code = code
  error.status = status
  return error
}

function hashPassword(password) {
  return bcrypt.hashSync(String(password), 10)
}

function verifyPassword(password, storedHash) {
  const hashText = String(storedHash || '')
  if (hashText.startsWith('$2a$') || hashText.startsWith('$2b$') || hashText.startsWith('$2y$')) {
    try {
      return bcrypt.compareSync(String(password), hashText)
    } catch {
      return false
    }
  }
  const parts = hashText.split(':')
  if (parts.length !== 2) return false
  const [salt, keyHex] = parts
  try {
    const keyBuffer = Buffer.from(keyHex, 'hex')
    const derived = crypto.scryptSync(String(password), salt, 64)
    return keyBuffer.length === derived.length && crypto.timingSafeEqual(keyBuffer, derived)
  } catch {
    return false
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex')
}

function mapUser(row) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    gender: row.gender || 'Prefer not to say',
    dateOfBirth: row.date_of_birth || '',
    avatarUrl: row.avatar_url || '',
    role: row.role,
    createdAt: row.created_at,
  }
}

function mapAddress(row) {
  if (!row) return null
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label || 'Home',
    fullName: row.full_name,
    phone: row.phone,
    street: row.street,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    country: row.country || 'India',
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function allowedGendersForUser(userGender) {
  if (userGender === 'Women') return ['Women', 'Unisex']
  if (userGender === 'Men') return ['Men', 'Unisex']
  return null
}

function mapProduct(row) {
  if (!row) return null
  let sizes
  try {
    const parsed = JSON.parse(row.sizes)
    sizes = Array.isArray(parsed) ? parsed : []
  } catch {
    sizes = []
  }
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: Number(row.price),
    gender: row.gender || 'Women',
    category: row.category,
    sizes,
    stock: Number(row.stock),
    isAvailable: Boolean(row.is_available),
    imageUrl: row.image_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function createStore({
  dbPath = DEFAULT_DB_PATH,
  uploadsDir = DEFAULT_UPLOADS_DIR,
  adminEmail = process.env.ADMIN_EMAIL || 'admin@closetlyplus.com',
  adminPassword = process.env.ADMIN_PASSWORD || 'ClosetlyAdmin2026!',
  seedInitialProducts = true,
} = {}) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  }
  fs.mkdirSync(uploadsDir, { recursive: true })

  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON;')
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;')
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT 'Prefer not to say',
      role TEXT NOT NULL CHECK(role IN ('user', 'admin')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      price REAL NOT NULL,
      gender TEXT NOT NULL DEFAULT 'Women',
      category TEXT NOT NULL,
      sizes TEXT NOT NULL,
      stock INTEGER NOT NULL,
      is_available INTEGER NOT NULL DEFAULT 1,
      image_url TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wishlist_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      size TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, product_id, size)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      total_amount REAL NOT NULL,
      status TEXT NOT NULL,
      shipping_name TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id TEXT,
      product_name TEXT NOT NULL,
      product_image_url TEXT NOT NULL,
      size TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_addresses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL DEFAULT 'Home',
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      street TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT 'India',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)

  // Safely migrate existing databases missing added columns
  const userColumns = db.prepare('PRAGMA table_info(users)').all()
  if (!userColumns.some((col) => col.name === 'gender')) {
    db.exec("ALTER TABLE users ADD COLUMN gender TEXT NOT NULL DEFAULT 'Prefer not to say';")
  }
  if (!userColumns.some((col) => col.name === 'phone')) {
    db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '';")
  }
  if (!userColumns.some((col) => col.name === 'date_of_birth')) {
    db.exec("ALTER TABLE users ADD COLUMN date_of_birth TEXT NOT NULL DEFAULT '';")
  }
  if (!userColumns.some((col) => col.name === 'avatar_url')) {
    db.exec("ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';")
  }
  const productColumns = db.prepare('PRAGMA table_info(products)').all()
  if (!productColumns.some((col) => col.name === 'gender')) {
    db.exec("ALTER TABLE products ADD COLUMN gender TEXT NOT NULL DEFAULT 'Women';")
  }
  const orderColumns = db.prepare('PRAGMA table_info(orders)').all()
  if (!orderColumns.some((col) => col.name === 'payment_status')) {
    db.exec("ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'Pending';")
  }
  if (!orderColumns.some((col) => col.name === 'updated_at')) {
    db.exec("ALTER TABLE orders ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';")
  }

  // Seed default admin account if no admin exists yet
  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()
  if (!existingAdmin && adminEmail && adminPassword) {
    const normalizedAdminEmail = String(adminEmail).trim().toLowerCase()
    const existingByEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedAdminEmail)
    if (!existingByEmail) {
      db.prepare(`
        INSERT INTO users (id, name, email, password_hash, role, created_at)
        VALUES (?, ?, ?, ?, 'admin', ?)
      `).run(
        crypto.randomUUID(),
        'Closetly Admin',
        normalizedAdminEmail,
        hashPassword(adminPassword),
        new Date().toISOString(),
      )
    }
  }

  // Seed curated initial + expanded 240+ catalogue products once (preserving existing admin/user rows)
  if (seedInitialProducts) {
    const v4Seeded = db.prepare("SELECT value FROM app_meta WHERE key = 'initial_catalogue_v4_320_seeded'").get()
    if (!v4Seeded) {
      let expandedSeed = []
      try {
        if (fs.existsSync(CATALOG_SEED_PATH)) {
          const parsedSeed = JSON.parse(fs.readFileSync(CATALOG_SEED_PATH, 'utf8'))
          if (Array.isArray(parsedSeed)) expandedSeed = parsedSeed
        }
      } catch {
        expandedSeed = []
      }
      const combinedSeed = [...INITIAL_PRODUCTS, ...expandedSeed]
      const findByName = db.prepare('SELECT id FROM products WHERE name = ? LIMIT 1')
      const insertProduct = db.prepare(`
        INSERT INTO products (id, name, description, price, gender, category, sizes, stock, is_available, image_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      const baseTimeMs = Date.now()
      db.exec('BEGIN;')
      try {
        combinedSeed.forEach((product, idx) => {
          if (findByName.get(product.name)) return
          const createdIso = new Date(baseTimeMs - idx * 1000).toISOString()
          insertProduct.run(
            crypto.randomUUID(),
            product.name,
            product.description,
            product.price,
            product.gender || 'Women',
            product.category,
            JSON.stringify(product.sizes),
            product.stock,
            product.isAvailable ? 1 : 0,
            product.imageUrl,
            createdIso,
            createdIso,
          )
        })
        db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('initial_catalogue_v2_seeded', '1')").run()
        db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('initial_catalogue_v3_240_seeded', '1')").run()
        db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('initial_catalogue_v4_320_seeded', '1')").run()
        db.exec('COMMIT;')
      } catch (seedErr) {
        db.exec('ROLLBACK;')
        throw seedErr
      }
    }
  }

  const registerUser = ({ name, email, password, gender = 'Prefer not to say' }) => {
    const cleanEmail = String(email || '').trim().toLowerCase()
    const cleanName = String(name || '').trim()
    const validGenders = new Set(['Women', 'Men', 'Prefer not to say'])
    const cleanGender = validGenders.has(gender) ? gender : 'Prefer not to say'
    if (!cleanName || !cleanEmail || !password) {
      throw createStoreError('Name, email, and password are required.', 'VALIDATION_ERROR', 400)
    }
    const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(cleanEmail)
    if (existing) {
      throw createStoreError(
        existing.role === 'admin'
          ? 'This email is already registered as an Administrator account. Use Admin Sign In, or register as a Customer with a different email.'
          : 'An account with this email already exists. Please sign in.',
        'EMAIL_EXISTS',
        409,
      )
    }

    const user = {
      id: crypto.randomUUID(),
      name: cleanName,
      email: cleanEmail,
      gender: cleanGender,
      role: 'user',
      createdAt: new Date().toISOString(),
    }
    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, gender, role, created_at)
      VALUES (?, ?, ?, ?, ?, 'user', ?)
    `).run(user.id, user.name, user.email, hashPassword(password), user.gender, user.createdAt)

    return user
  }

  const registerAdmin = ({ name, email, password }) => {
    const cleanEmail = String(email || '').trim().toLowerCase()
    const cleanName = String(name || '').trim()
    if (!cleanName || !cleanEmail || !password) {
      throw createStoreError('Full name, email, and password are required.', 'VALIDATION_ERROR', 400)
    }
    const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(cleanEmail)
    if (existing) {
      throw createStoreError(
        existing.role === 'user'
          ? 'This email is already registered as a Customer User account. Use a separate email address to create an Admin account.'
          : 'An admin account with this email already exists. Please sign in on Admin Sign In.',
        'EMAIL_EXISTS',
        409,
      )
    }

    const adminUser = {
      id: crypto.randomUUID(),
      name: cleanName,
      email: cleanEmail,
      gender: 'Prefer not to say',
      role: 'admin',
      createdAt: new Date().toISOString(),
    }
    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, gender, role, created_at)
      VALUES (?, ?, ?, ?, 'Prefer not to say', 'admin', ?)
    `).run(adminUser.id, adminUser.name, adminUser.email, hashPassword(password), adminUser.createdAt)

    return adminUser
  }

  const updateUserProfile = (userId, { name, gender, phone, dateOfBirth }) => {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
    if (!row) throw createStoreError('User account not found.', 'NOT_FOUND', 404)
    const validGenders = new Set(['Women', 'Men', 'Prefer not to say'])
    const nextName = String(name ?? row.name).trim()
    const nextGender = gender !== undefined && validGenders.has(gender) ? gender : row.gender
    const nextPhone = phone !== undefined ? String(phone || '').trim() : (row.phone || '')
    const nextDob = dateOfBirth !== undefined ? String(dateOfBirth || '').trim() : (row.date_of_birth || '')
    if (!nextName || nextName.length < 2) {
      throw createStoreError('Name must be at least 2 characters.', 'VALIDATION_ERROR', 400)
    }
    db.prepare(`
      UPDATE users
      SET name = ?, gender = ?, phone = ?, date_of_birth = ?
      WHERE id = ?
    `).run(nextName, nextGender, nextPhone, nextDob, userId)
    return mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId))
  }

  const updateUserAvatar = (userId, avatarUrl = '') => {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
    if (!row) throw createStoreError('User account not found.', 'NOT_FOUND', 404)
    const previousAvatarUrl = row.avatar_url || ''
    db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(String(avatarUrl || '').trim(), userId)
    return {
      user: mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId)),
      previousAvatarUrl,
    }
  }

  const listAddresses = (userId) => {
    const rows = db.prepare(`
      SELECT * FROM user_addresses
      WHERE user_id = ?
      ORDER BY is_default DESC, created_at DESC
    `).all(userId)
    return rows.map(mapAddress)
  }

  const createAddress = (userId, { label = 'Home', fullName, phone, street, city, state, postalCode, country = 'India', isDefault = false }) => {
    const cleanFullName = String(fullName || '').trim()
    const cleanPhone = String(phone || '').trim()
    const cleanStreet = String(street || '').trim()
    const cleanCity = String(city || '').trim()
    const cleanState = String(state || '').trim()
    const cleanPostal = String(postalCode || '').trim()
    const cleanLabel = String(label || 'Home').trim() || 'Home'
    const cleanCountry = String(country || 'India').trim() || 'India'
    if (!cleanFullName || !cleanPhone || !cleanStreet || !cleanCity || !cleanState || !cleanPostal) {
      throw createStoreError('Please complete all required delivery address fields.', 'VALIDATION_ERROR', 400)
    }

    const existingCount = db.prepare('SELECT COUNT(*) AS count FROM user_addresses WHERE user_id = ?').get(userId).count
    const shouldBeDefault = Boolean(isDefault) || existingCount === 0
    const id = crypto.randomUUID()
    const now = new Date().toISOString()

    db.exec('BEGIN IMMEDIATE')
    try {
      if (shouldBeDefault) {
        db.prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?').run(userId)
      }
      db.prepare(`
        INSERT INTO user_addresses (id, user_id, label, full_name, phone, street, city, state, postal_code, country, is_default, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, userId, cleanLabel, cleanFullName, cleanPhone, cleanStreet, cleanCity, cleanState, cleanPostal, cleanCountry, shouldBeDefault ? 1 : 0, now, now)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    const address = mapAddress(db.prepare('SELECT * FROM user_addresses WHERE id = ?').get(id))
    return { address, addresses: listAddresses(userId) }
  }

  const updateAddress = (userId, addressId, { label = 'Home', fullName, phone, street, city, state, postalCode, country = 'India', isDefault }) => {
    const existing = db.prepare('SELECT * FROM user_addresses WHERE id = ? AND user_id = ?').get(addressId, userId)
    if (!existing) throw createStoreError('Delivery address not found.', 'NOT_FOUND', 404)

    const cleanFullName = String(fullName ?? existing.full_name).trim()
    const cleanPhone = String(phone ?? existing.phone).trim()
    const cleanStreet = String(street ?? existing.street).trim()
    const cleanCity = String(city ?? existing.city).trim()
    const cleanState = String(state ?? existing.state).trim()
    const cleanPostal = String(postalCode ?? existing.postal_code).trim()
    const cleanLabel = String(label ?? existing.label).trim() || 'Home'
    const cleanCountry = String(country ?? existing.country).trim() || 'India'
    if (!cleanFullName || !cleanPhone || !cleanStreet || !cleanCity || !cleanState || !cleanPostal) {
      throw createStoreError('Please complete all required delivery address fields.', 'VALIDATION_ERROR', 400)
    }

    const shouldBeDefault = isDefault === undefined ? Boolean(existing.is_default) : Boolean(isDefault)
    const now = new Date().toISOString()

    db.exec('BEGIN IMMEDIATE')
    try {
      if (shouldBeDefault) {
        db.prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?').run(userId)
      }
      db.prepare(`
        UPDATE user_addresses
        SET label = ?, full_name = ?, phone = ?, street = ?, city = ?, state = ?, postal_code = ?, country = ?, is_default = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `).run(cleanLabel, cleanFullName, cleanPhone, cleanStreet, cleanCity, cleanState, cleanPostal, cleanCountry, shouldBeDefault ? 1 : 0, now, addressId, userId)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    const address = mapAddress(db.prepare('SELECT * FROM user_addresses WHERE id = ?').get(addressId))
    return { address, addresses: listAddresses(userId) }
  }

  const setDefaultAddress = (userId, addressId) => {
    const existing = db.prepare('SELECT * FROM user_addresses WHERE id = ? AND user_id = ?').get(addressId, userId)
    if (!existing) throw createStoreError('Delivery address not found.', 'NOT_FOUND', 404)
    const now = new Date().toISOString()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?').run(userId)
      db.prepare('UPDATE user_addresses SET is_default = 1, updated_at = ? WHERE id = ? AND user_id = ?').run(now, addressId, userId)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
    return listAddresses(userId)
  }

  const deleteAddress = (userId, addressId) => {
    const existing = db.prepare('SELECT * FROM user_addresses WHERE id = ? AND user_id = ?').get(addressId, userId)
    if (!existing) throw createStoreError('Delivery address not found.', 'NOT_FOUND', 404)

    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM user_addresses WHERE id = ? AND user_id = ?').run(addressId, userId)
      if (existing.is_default) {
        const nextRow = db.prepare(`
          SELECT id FROM user_addresses
          WHERE user_id = ?
          ORDER BY created_at DESC
          LIMIT 1
        `).get(userId)
        if (nextRow) {
          db.prepare('UPDATE user_addresses SET is_default = 1 WHERE id = ?').run(nextRow.id)
        }
      }
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
    return listAddresses(userId)
  }

  const isGenuineAccount = (row) => {
    const email = String(row?.email || '').trim().toLowerCase()
    const name = String(row?.name || '').trim().toLowerCase()
    const seedEmail = String(adminEmail || '').trim().toLowerCase()
    if (!email) return false
    if (seedEmail && email === seedEmail) return false
    if (/@(example\.(com|org|net)|test\.com|localhost|invalid)$/i.test(email)) return false
    const localPart = email.split('@')[0] || ''
    if (/^(e2e[._-]|bench[._-]|shopper-|verify\.admin\.|dummy|fakeadmin|testuser|test-shopper)/i.test(localPart)) {
      return false
    }
    if (/^(e2e user|bench user|test shopper|closetly admin|fake admin|dummy user|vision user)$/i.test(name)) {
      return false
    }
    return true
  }

  const listUsers = ({ includeSystemAndTest = false } = {}) => {
    const rows = db.prepare(`
      SELECT id, name, email, gender, role, created_at
      FROM users
      ORDER BY created_at DESC
    `).all()
    const mapped = rows.map(mapUser)
    return includeSystemAndTest ? mapped : mapped.filter(isGenuineAccount)
  }

  const setUserRoleById = (userId, nextRole, actingAdminId = '') => {
    if (nextRole !== 'user' && nextRole !== 'admin') {
      throw createStoreError('Invalid role specified.', 'VALIDATION_ERROR', 400)
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
    if (!row) {
      throw createStoreError('Account not found.', 'NOT_FOUND', 404)
    }
    if (actingAdminId && row.id === actingAdminId && nextRole !== 'admin') {
      throw createStoreError('You cannot remove administrator access from your own currently signed-in account.', 'FORBIDDEN', 400)
    }
    if (row.role !== nextRole) {
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(nextRole, row.id)
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id)
    }
    return mapUser(db.prepare('SELECT id, name, email, gender, role, created_at FROM users WHERE id = ?').get(row.id))
  }

  const promoteUserToAdminByEmail = (email) => {
    const cleanEmail = String(email || '').trim().toLowerCase()
    if (!cleanEmail) {
      throw createStoreError('Enter the email address of the account to promote.', 'VALIDATION_ERROR', 400)
    }
    const row = db.prepare('SELECT id, name, email, gender, role, created_at FROM users WHERE email = ?').get(cleanEmail)
    if (!row) {
      throw createStoreError(`No existing account found with email "${cleanEmail}".`, 'NOT_FOUND', 404)
    }
    if (row.role === 'admin') {
      return { user: mapUser(row), previousRole: 'admin', alreadyAdmin: true }
    }
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(row.id)
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id)
    const updated = db.prepare('SELECT id, name, email, gender, role, created_at FROM users WHERE id = ?').get(row.id)
    return { user: mapUser(updated), previousRole: row.role, alreadyAdmin: false }
  }

  const authenticateUser = ({ email, password }) => {
    const cleanEmail = String(email || '').trim().toLowerCase()
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail)
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw createStoreError('Invalid email or password.', 'INVALID_CREDENTIALS', 401)
    }
    if (!String(row.password_hash || '').startsWith('$2')) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), row.id)
    }
    return mapUser(row)
  }

  const requestPasswordReset = ({ email, portalRole = 'user' }) => {
    const cleanEmail = String(email || '').trim().toLowerCase()
    if (!cleanEmail) {
      throw createStoreError('Enter your registered email address.', 'VALIDATION_ERROR', 400)
    }

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail)
    if (!row) {
      throw createStoreError(
        portalRole === 'admin'
          ? 'No administrator account found with this email.'
          : 'No user account found with this email.',
        'NOT_FOUND',
        404,
      )
    }
    if (portalRole === 'admin' && row.role !== 'admin') {
      throw createStoreError('This email belongs to a customer account. Use User Sign In to reset it.', 'ROLE_MISMATCH', 403)
    }
    if (portalRole === 'user' && row.role === 'admin') {
      throw createStoreError('Use the Admin Sign In portal to reset administrator passwords.', 'ROLE_MISMATCH', 403)
    }

    const code = String(crypto.randomInt(100000, 1000000))
    const now = Date.now()
    const createdAt = new Date(now).toISOString()
    const expiresAt = new Date(now + 15 * 60 * 1000).toISOString()

    db.prepare('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(createdAt, row.id)
    db.prepare(`
      INSERT INTO password_resets (id, user_id, token_hash, expires_at, used_at, created_at)
      VALUES (?, ?, ?, ?, NULL, ?)
    `).run(crypto.randomUUID(), row.id, hashToken(code), expiresAt, createdAt)

    return { email: row.email, expiresAt, resetCode: code }
  }

  const resetPassword = ({ email, code, newPassword, portalRole = 'user' }) => {
    const cleanEmail = String(email || '').trim().toLowerCase()
    const cleanCode = String(code || '').trim()
    if (!cleanEmail || !cleanCode || !newPassword || String(newPassword).length < 6) {
      throw createStoreError('Enter your email, reset code, and a new password (at least 6 characters).', 'VALIDATION_ERROR', 400)
    }

    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail)
    if (!userRow) {
      throw createStoreError('Invalid email or reset code.', 'INVALID_RESET_CODE', 400)
    }
    if (portalRole === 'admin' && userRow.role !== 'admin') {
      throw createStoreError('This account is not an administrator account.', 'ROLE_MISMATCH', 403)
    }
    if (portalRole === 'user' && userRow.role === 'admin') {
      throw createStoreError('Use the Admin Sign In portal to reset administrator passwords.', 'ROLE_MISMATCH', 403)
    }

    const resetRow = db.prepare(`
      SELECT *
      FROM password_resets
      WHERE user_id = ? AND token_hash = ? AND used_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1
    `).get(userRow.id, hashToken(cleanCode))

    if (!resetRow || Date.parse(resetRow.expires_at) <= Date.now()) {
      throw createStoreError('Invalid or expired password reset code.', 'INVALID_RESET_CODE', 400)
    }

    const nowIso = new Date().toISOString()
    db.exec('BEGIN;')
    try {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userRow.id)
      db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(nowIso, resetRow.id)
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userRow.id)
      db.exec('COMMIT;')
    } catch (err) {
      db.exec('ROLLBACK;')
      throw err
    }

    return mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userRow.id))
  }

  const createSession = (userId) => {
    const token = crypto.randomBytes(32).toString('hex')
    const now = Date.now()
    const createdAt = new Date(now).toISOString()
    const expiresAt = new Date(now + SESSION_TTL_MS).toISOString()
    db.prepare(`
      INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `).run(hashToken(token), userId, expiresAt, createdAt)
    return { token, expiresAt }
  }

  const getUserBySessionToken = (token) => {
    if (!token) return null
    const row = db.prepare(`
      SELECT u.*, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(hashToken(token))
    if (!row) return null
    if (Date.parse(row.expires_at) <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
      return null
    }
    return mapUser(row)
  }

  const deleteSession = (token) => {
    if (!token) return
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
  }

  const listProducts = ({ includeUnavailable = false, category = '', gender = '', allowedGenders = null, search = '', sort = 'newest' } = {}) => {
    const parsedQuery = parseProductSearchQuery(search)
    const effectiveGender = gender && parsedQuery.gender && gender !== parsedQuery.gender
      ? '__MISMATCH__'
      : (gender || parsedQuery.gender)
    const effectiveCategory = category && parsedQuery.category && category !== parsedQuery.category
      ? '__MISMATCH__'
      : (category || parsedQuery.category)

    if (effectiveGender === '__MISMATCH__' || effectiveCategory === '__MISMATCH__') {
      return []
    }
    if (effectiveGender && Array.isArray(allowedGenders) && !allowedGenders.includes(effectiveGender)) {
      return []
    }

    const conditions = []
    const params = []
    if (!includeUnavailable) {
      conditions.push('p.is_available = 1')
    }
    if (effectiveGender) {
      conditions.push('p.gender = ?')
      params.push(effectiveGender)
    } else if (Array.isArray(allowedGenders) && allowedGenders.length) {
      conditions.push(`p.gender IN (${allowedGenders.map(() => '?').join(', ')})`)
      params.push(...allowedGenders)
    }
    if (effectiveCategory) {
      if (effectiveCategory === 'Bottoms' || effectiveCategory === 'Pants') {
        conditions.push("p.category IN ('Bottoms', 'Pants')")
      } else if (effectiveCategory === 'Skirts') {
        conditions.push("p.category IN ('Short Skirts', 'Long Skirts')")
      } else if (effectiveCategory === 'Tops') {
        conditions.push("p.category IN ('Tops', 'Long Tops', 'Crop Tops')")
      } else {
        conditions.push('p.category = ?')
        params.push(effectiveCategory)
      }
    }
    for (const kw of parsedQuery.keywords) {
      conditions.push('(LOWER(p.name) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(p.category) LIKE ? OR LOWER(p.gender) LIKE ?)')
      const pattern = `%${kw}%`
      params.push(pattern, pattern, pattern, pattern)
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    let orderClause = 'ORDER BY p.created_at DESC'
    if (sort === 'price_asc') {
      orderClause = 'ORDER BY p.price ASC, p.created_at DESC'
    } else if (sort === 'price_desc') {
      orderClause = 'ORDER BY p.price DESC, p.created_at DESC'
    } else if (sort === 'popularity') {
      orderClause = 'ORDER BY (COALESCE(oi.order_qty, 0) * 5 + COALESCE(wi.wish_count, 0) * 2 + p.stock) DESC, p.created_at DESC'
    }
    const rows = db.prepare(`
      SELECT p.*
      FROM products p
      LEFT JOIN (
        SELECT product_id, SUM(quantity) AS order_qty
        FROM order_items
        GROUP BY product_id
      ) oi ON oi.product_id = p.id
      LEFT JOIN (
        SELECT product_id, COUNT(*) AS wish_count
        FROM wishlist_items
        GROUP BY product_id
      ) wi ON wi.product_id = p.id
      ${whereClause}
      ${orderClause}
    `).all(...params)
    return rows.map(mapProduct)
  }

  const getProduct = (id) => {
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id)
    return mapProduct(row)
  }

  const createProduct = ({ name, description, price, gender = 'Women', category, sizes, stock, isAvailable = true, imageUrl }) => {
    const now = new Date().toISOString()
    const id = crypto.randomUUID()
    db.prepare(`
      INSERT INTO products (id, name, description, price, gender, category, sizes, stock, is_available, image_url, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      name,
      description,
      Number(price),
      gender,
      category,
      JSON.stringify(sizes),
      Number(stock),
      isAvailable ? 1 : 0,
      imageUrl,
      now,
      now,
    )
    return getProduct(id)
  }

  const updateProduct = (id, updates) => {
    const existing = getProduct(id)
    if (!existing) {
      throw createStoreError('Product not found.', 'NOT_FOUND', 404)
    }
    const next = {
      name: updates.name ?? existing.name,
      description: updates.description ?? existing.description,
      price: updates.price !== undefined ? Number(updates.price) : existing.price,
      gender: updates.gender ?? existing.gender,
      category: updates.category ?? existing.category,
      sizes: updates.sizes ?? existing.sizes,
      stock: updates.stock !== undefined ? Number(updates.stock) : existing.stock,
      isAvailable: updates.isAvailable !== undefined ? Boolean(updates.isAvailable) : existing.isAvailable,
      imageUrl: updates.imageUrl ?? existing.imageUrl,
    }
    db.prepare(`
      UPDATE products
      SET name = ?, description = ?, price = ?, gender = ?, category = ?, sizes = ?, stock = ?, is_available = ?, image_url = ?, updated_at = ?
      WHERE id = ?
    `).run(
      next.name,
      next.description,
      next.price,
      next.gender,
      next.category,
      JSON.stringify(next.sizes),
      next.stock,
      next.isAvailable ? 1 : 0,
      next.imageUrl,
      new Date().toISOString(),
      id,
    )
    return getProduct(id)
  }

  const deleteProduct = (id) => {
    const existing = getProduct(id)
    if (!existing) {
      throw createStoreError('Product not found.', 'NOT_FOUND', 404)
    }
    db.prepare('DELETE FROM products WHERE id = ?').run(id)
    return existing
  }

  const getCart = (userId) => {
    const rows = db.prepare(`
      SELECT c.id, c.product_id, c.size, c.quantity, c.created_at, c.updated_at,
             p.name, p.price, p.category, p.sizes, p.stock, p.is_available, p.image_url
      FROM cart_items c
      JOIN products p ON p.id = c.product_id
      WHERE c.user_id = ?
      ORDER BY c.created_at ASC
    `).all(userId)

    const items = rows.map((row) => ({
      id: row.id,
      productId: row.product_id,
      size: row.size,
      quantity: Number(row.quantity),
      product: {
        id: row.product_id,
        name: row.name,
        price: Number(row.price),
        category: row.category,
        stock: Number(row.stock),
        isAvailable: Boolean(row.is_available),
        imageUrl: row.image_url,
      },
      lineTotal: Number((Number(row.price) * Number(row.quantity)).toFixed(2)),
    }))
    const subtotal = Number(items.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2))
    const totalCount = items.reduce((sum, item) => sum + item.quantity, 0)
    return { items, subtotal, totalCount }
  }

  const addToCart = (userId, { productId, size, quantity = 1 }) => {
    const product = getProduct(productId)
    if (!product || !product.isAvailable) {
      throw createStoreError('This product is currently unavailable.', 'PRODUCT_UNAVAILABLE', 404)
    }
    if (product.stock <= 0) {
      throw createStoreError('This product is currently out of stock.', 'OUT_OF_STOCK', 400)
    }
    if (!product.sizes.includes(size)) {
      throw createStoreError(`Please select an available size (${product.sizes.join(', ')}).`, 'INVALID_SIZE', 400)
    }
    const qty = Number(quantity)
    if (!Number.isInteger(qty) || qty < 1) {
      throw createStoreError('Quantity must be at least 1.', 'INVALID_QUANTITY', 400)
    }

    const existing = db.prepare(
      'SELECT * FROM cart_items WHERE user_id = ? AND product_id = ? AND size = ?',
    ).get(userId, productId, size)

    const nextQuantity = (existing ? Number(existing.quantity) : 0) + qty
    if (nextQuantity > product.stock) {
      throw createStoreError(`Only ${product.stock} left in stock for ${product.name}.`, 'INSUFFICIENT_STOCK', 400)
    }

    const now = new Date().toISOString()
    if (existing) {
      db.prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ?').run(nextQuantity, now, existing.id)
    } else {
      db.prepare(`
        INSERT INTO cart_items (id, user_id, product_id, size, quantity, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), userId, productId, size, nextQuantity, now, now)
    }
    return getCart(userId)
  }

  const updateCartItem = (userId, itemId, quantity) => {
    const existing = db.prepare('SELECT * FROM cart_items WHERE id = ? AND user_id = ?').get(itemId, userId)
    if (!existing) {
      throw createStoreError('Cart item not found.', 'NOT_FOUND', 404)
    }
    const qty = Number(quantity)
    if (!Number.isInteger(qty) || qty < 0) {
      throw createStoreError('Quantity must be a whole number.', 'INVALID_QUANTITY', 400)
    }
    if (qty === 0) {
      db.prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?').run(itemId, userId)
      return getCart(userId)
    }

    const product = getProduct(existing.product_id)
    if (!product || !product.isAvailable) {
      throw createStoreError('This product is no longer available.', 'PRODUCT_UNAVAILABLE', 400)
    }
    if (qty > product.stock) {
      throw createStoreError(`Only ${product.stock} left in stock for ${product.name}.`, 'INSUFFICIENT_STOCK', 400)
    }
    db.prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(qty, new Date().toISOString(), itemId, userId)
    return getCart(userId)
  }

  const removeCartItem = (userId, itemId) => {
    const info = db.prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?').run(itemId, userId)
    if (!info.changes) {
      throw createStoreError('Cart item not found.', 'NOT_FOUND', 404)
    }
    return getCart(userId)
  }

  const createOrder = (userId, { shippingName, shippingAddress }) => {
    const cleanName = String(shippingName || '').trim()
    const cleanAddress = String(shippingAddress || '').trim()
    if (!cleanName || !cleanAddress) {
      throw createStoreError('Recipient name and delivery address are required to place an order.', 'VALIDATION_ERROR', 400)
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      const cartRows = db.prepare(`
        SELECT c.id, c.product_id, c.size, c.quantity,
               p.name, p.price, p.stock, p.is_available, p.image_url
        FROM cart_items c
        JOIN products p ON p.id = c.product_id
        WHERE c.user_id = ?
      `).all(userId)

      if (!cartRows.length) {
        throw createStoreError('Your shopping bag is empty.', 'EMPTY_CART', 400)
      }

      let totalAmount = 0
      for (const row of cartRows) {
        if (!row.is_available) {
          throw createStoreError(`${row.name} is no longer available.`, 'PRODUCT_UNAVAILABLE', 400)
        }
        if (Number(row.quantity) > Number(row.stock)) {
          throw createStoreError(`Only ${row.stock} of ${row.name} remain in stock.`, 'INSUFFICIENT_STOCK', 400)
        }
        totalAmount += Number(row.price) * Number(row.quantity)
      }
      totalAmount = Number(totalAmount.toFixed(2))

      const orderId = crypto.randomUUID()
      const createdAt = new Date().toISOString()
      db.prepare(`
        INSERT INTO orders (id, user_id, total_amount, status, payment_status, shipping_name, shipping_address, created_at, updated_at)
        VALUES (?, ?, ?, 'Confirmed', 'Pending', ?, ?, ?, ?)
      `).run(orderId, userId, totalAmount, cleanName, cleanAddress, createdAt, createdAt)

      const insertOrderItem = db.prepare(`
        INSERT INTO order_items (id, order_id, product_id, product_name, product_image_url, size, quantity, unit_price)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      const decrementStock = db.prepare('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?')

      const items = []
      for (const row of cartRows) {
        insertOrderItem.run(
          crypto.randomUUID(),
          orderId,
          row.product_id,
          row.name,
          row.image_url,
          row.size,
          Number(row.quantity),
          Number(row.price),
        )
        decrementStock.run(Number(row.quantity), createdAt, row.product_id)
        items.push({
          productId: row.product_id,
          productName: row.name,
          productImageUrl: row.image_url,
          size: row.size,
          quantity: Number(row.quantity),
          unitPrice: Number(row.price),
        })
      }

      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId)
      db.exec('COMMIT')

      return {
        id: orderId,
        totalAmount,
        status: 'Confirmed',
        paymentStatus: 'Pending',
        shippingName: cleanName,
        shippingAddress: cleanAddress,
        createdAt,
        updatedAt: createdAt,
        items,
      }
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  const listOrders = (userId) => {
    const orderRows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(userId)
    const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?')
    return orderRows.map((order) => ({
      id: order.id,
      totalAmount: Number(order.total_amount),
      status: order.status,
      paymentStatus: order.payment_status || (order.status === 'Cancelled' ? 'Cancelled' : order.status === 'Delivered' ? 'Paid' : 'Pending'),
      shippingName: order.shipping_name,
      shippingAddress: order.shipping_address,
      createdAt: order.created_at,
      updatedAt: order.updated_at || order.created_at,
      items: itemStmt.all(order.id).map((item) => ({
        id: item.id,
        productId: item.product_id,
        productName: item.product_name,
        productImageUrl: item.product_image_url,
        size: item.size,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unit_price),
      })),
    }))
  }

  const cancelOrder = (userId, orderId) => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId)
    if (!order) {
      throw createStoreError('Order not found.', 'NOT_FOUND', 404)
    }
    if (order.status !== 'Confirmed' && order.status !== 'Processing') {
      throw createStoreError(
        `Orders in "${order.status}" status can no longer be cancelled.`,
        'ORDER_NOT_CANCELLABLE',
        400,
      )
    }

    const now = new Date().toISOString()
    db.exec('BEGIN IMMEDIATE')
    try {
      const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId)
      const restoreStock = db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?')
      for (const item of items) {
        if (item.product_id) {
          restoreStock.run(Number(item.quantity), now, item.product_id)
        }
      }
      db.prepare("UPDATE orders SET status = 'Cancelled', payment_status = 'Cancelled', updated_at = ? WHERE id = ? AND user_id = ?")
        .run(now, orderId, userId)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    return listOrders(userId).find((entry) => entry.id === orderId)
  }

  const reorderOrder = (userId, orderId) => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId)
    if (!order) {
      throw createStoreError('Order not found.', 'NOT_FOUND', 404)
    }
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId)
    let addedCount = 0
    const skippedItems = []

    for (const item of items) {
      if (!item.product_id) {
        skippedItems.push(item.product_name)
        continue
      }
      const product = getProduct(item.product_id)
      if (!product || !product.isAvailable || product.stock <= 0) {
        skippedItems.push(item.product_name)
        continue
      }
      const chosenSize = product.sizes.includes(item.size) ? item.size : product.sizes[0]
      if (!chosenSize) {
        skippedItems.push(item.product_name)
        continue
      }
      const existingInCart = db.prepare(
        'SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ? AND size = ?',
      ).get(userId, product.id, chosenSize)
      const roomLeft = Math.max(0, product.stock - Number(existingInCart?.quantity || 0))
      const qtyToAdd = Math.min(Number(item.quantity) || 1, roomLeft)
      if (qtyToAdd <= 0) {
        skippedItems.push(item.product_name)
        continue
      }
      addToCart(userId, { productId: product.id, size: chosenSize, quantity: qtyToAdd })
      addedCount += qtyToAdd
    }

    if (addedCount === 0) {
      throw createStoreError(
        'None of the products from this order are currently available in stock to reorder.',
        'REORDER_UNAVAILABLE',
        400,
      )
    }

    return {
      cart: getCart(userId),
      addedCount,
      skippedItems,
    }
  }

  const getWishlist = (userId) => {
    const rows = db.prepare(`
      SELECT w.id AS wishlist_id, w.created_at AS wishlisted_at, p.*
      FROM wishlist_items w
      JOIN products p ON p.id = w.product_id
      WHERE w.user_id = ?
      ORDER BY w.created_at DESC
    `).all(userId)
    return rows.map((row) => ({
      ...mapProduct(row),
      wishlistId: row.wishlist_id,
      wishlistedAt: row.wishlisted_at,
    }))
  }

  const addToWishlist = (userId, productId) => {
    const product = getProduct(productId)
    if (!product || !product.isAvailable) {
      throw createStoreError('This product is currently unavailable.', 'PRODUCT_UNAVAILABLE', 404)
    }
    db.prepare(`
      INSERT OR IGNORE INTO wishlist_items (id, user_id, product_id, created_at)
      VALUES (?, ?, ?, ?)
    `).run(crypto.randomUUID(), userId, productId, new Date().toISOString())
    return getWishlist(userId)
  }

  const removeFromWishlist = (userId, productId) => {
    db.prepare('DELETE FROM wishlist_items WHERE user_id = ? AND product_id = ?').run(userId, productId)
    return getWishlist(userId)
  }

  const listAllOrders = () => {
    const orderRows = db.prepare(`
      SELECT o.*, u.name AS customer_name, u.email AS customer_email
      FROM orders o
      JOIN users u ON u.id = o.user_id
      ORDER BY o.created_at DESC
    `).all()
    const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?')
    return orderRows.map((order) => ({
      id: order.id,
      userId: order.user_id,
      customerName: order.customer_name,
      customerEmail: order.customer_email,
      totalAmount: Number(order.total_amount),
      status: order.status,
      paymentStatus: order.payment_status || (order.status === 'Cancelled' ? 'Cancelled' : order.status === 'Delivered' ? 'Paid' : 'Pending'),
      shippingName: order.shipping_name,
      shippingAddress: order.shipping_address,
      createdAt: order.created_at,
      updatedAt: order.updated_at || order.created_at,
      items: itemStmt.all(order.id).map((item) => ({
        id: item.id,
        productId: item.product_id,
        productName: item.product_name,
        productImageUrl: item.product_image_url,
        size: item.size,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unit_price),
      })),
    }))
  }

  const updateOrderStatus = (orderId, status) => {
    const allowed = new Set(['Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'])
    if (!allowed.has(status)) {
      throw createStoreError('Invalid order status.', 'VALIDATION_ERROR', 400)
    }
    const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId)
    if (!existing) throw createStoreError('Order not found.', 'NOT_FOUND', 404)
    const now = new Date().toISOString()
    let nextPaymentStatus = existing.payment_status || 'Pending'
    if (status === 'Cancelled') {
      nextPaymentStatus = 'Cancelled'
    } else if (status === 'Delivered' && nextPaymentStatus === 'Pending') {
      nextPaymentStatus = 'Paid'
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      if (status === 'Cancelled' && existing.status !== 'Cancelled') {
        const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId)
        const restoreStock = db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?')
        for (const item of items) {
          if (item.product_id) restoreStock.run(Number(item.quantity), now, item.product_id)
        }
      }
      db.prepare('UPDATE orders SET status = ?, payment_status = ?, updated_at = ? WHERE id = ?')
        .run(status, nextPaymentStatus, now, orderId)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    return listAllOrders().find((order) => order.id === orderId)
  }

  const getContactInfo = () => {
    const readMeta = (key, fallback = '') => db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key)?.value ?? fallback
    return {
      email: readMeta('contact_email', process.env.CONTACT_EMAIL || 'hello@closetlyplus.com'),
      phone: readMeta('contact_phone', process.env.CONTACT_PHONE || ''),
      address: readMeta('contact_address', process.env.CONTACT_ADDRESS || ''),
    }
  }

  const updateContactInfo = ({ email, phone = '', address = '' }) => {
    const upsert = db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)')
    upsert.run('contact_email', String(email || '').trim())
    upsert.run('contact_phone', String(phone || '').trim())
    upsert.run('contact_address', String(address || '').trim())
    return getContactInfo()
  }

  const createContactMessage = ({ name, email, subject, message }) => {
    const id = crypto.randomUUID()
    const createdAt = new Date().toISOString()
    db.prepare(`
      INSERT INTO contact_messages (id, name, email, subject, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, String(name).trim(), String(email).trim(), String(subject).trim(), String(message).trim(), createdAt)
    return { id, name, email, subject, message, createdAt }
  }

  const close = () => {
    db.close()
  }

  return {
    uploadsDir,
    registerUser,
    registerAdmin,
    updateUserProfile,
    updateUserAvatar,
    listAddresses,
    createAddress,
    updateAddress,
    setDefaultAddress,
    deleteAddress,
    listUsers,
    setUserRoleById,
    promoteUserToAdminByEmail,
    authenticateUser,
    requestPasswordReset,
    resetPassword,
    createSession,
    getUserBySessionToken,
    deleteSession,
    listProducts,
    getProduct,
    createProduct,
    updateProduct,
    deleteProduct,
    getCart,
    addToCart,
    updateCartItem,
    removeCartItem,
    getWishlist,
    addToWishlist,
    removeFromWishlist,
    createOrder,
    listOrders,
    cancelOrder,
    reorderOrder,
    listAllOrders,
    updateOrderStatus,
    getContactInfo,
    updateContactInfo,
    createContactMessage,
    close,
  }
}
