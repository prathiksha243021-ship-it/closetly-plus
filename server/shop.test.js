import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createApp } from './app.js'
import { createStore } from './db.js'

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52])

async function withLiveApp(run) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'closetly-shop-test-'))
  const uploadsDir = path.join(tempDir, 'uploads')
  const store = createStore({
    dbName: path.basename(tempDir).replace(/[^a-zA-Z0-9]/g, '_'),
    uploadsDir,
    adminEmail: 'admin@closetlyplus.com',
    adminPassword: 'TestAdminPassword123!',
    seedInitialProducts: false,
  })
  await store.ready
  const app = createApp({ store })
  const server = app.listen(0)
  await once(server, 'listening')
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}`

  try {
    await run({ baseUrl, store, uploadsDir })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    await store.dropDatabase()
    await store.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

function extractCookie(response) {
  const raw = response.headers.get('set-cookie') || ''
  return raw.split(';')[0]
}

test('enforces role-based access control and end-to-end admin product, user cart, and order isolation', async () => {
  await withLiveApp(async ({ baseUrl, uploadsDir }) => {
    // 1. Unauthenticated access to protected cart, orders, and admin routes is blocked
    const unauthCart = await fetch(`${baseUrl}/api/cart`)
    assert.equal(unauthCart.status, 401)
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/products`, { method: 'POST', body: new FormData() })
    assert.equal(unauthAdmin.status, 401)

    // 2. Register User A (even if trying to pass role: 'admin', role stays 'user') -> then Sign In
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alice', email: 'alice@example.com', password: 'Password123!', role: 'admin' }),
    })
    assert.equal(regA.status, 201)
    assert.equal(regA.headers.get('set-cookie'), null)
    const regABody = await regA.json()
    assert.equal(regABody.user.role, 'user')
    assert.equal(regABody.message, 'Account created successfully. Please sign in.')

    const loginA = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'Password123!' }),
    })
    assert.equal(loginA.status, 200)
    const cookieA = extractCookie(loginA)
    assert.ok(cookieA.startsWith('closetly_user_session='))

    // 3. Normal user cannot add, edit, or delete admin products
    const userAddAttempt = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: new FormData(),
    })
    assert.equal(userAddAttempt.status, 403)

    // 4. Separate Admin vs User authentication portals
    const adminViaUserPortal = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@closetlyplus.com', password: 'TestAdminPassword123!' }),
    })
    assert.equal(adminViaUserPortal.status, 403)

    const userViaAdminPortal = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'Password123!' }),
    })
    assert.equal(userViaAdminPortal.status, 403)

    const adminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@closetlyplus.com', password: 'TestAdminPassword123!' }),
    })
    assert.equal(adminLogin.status, 200)
    const adminBody = await adminLogin.json()
    assert.equal(adminBody.user.role, 'admin')
    const adminCookie = extractCookie(adminLogin)

    // 5. Admin creates a product with gender + uploaded PNG image
    const createForm = new FormData()
    createForm.append('name', 'Silk Wrap Dress')
    createForm.append('description', 'Fluid silk midi wrap dress in champagne ivory.')
    createForm.append('price', '195')
    createForm.append('gender', 'Women')
    createForm.append('category', 'Dresses')
    createForm.append('sizes', 'XS, S, M, L')
    createForm.append('stock', '5')
    createForm.append('isAvailable', 'true')
    createForm.append('image', new Blob([pngSignature], { type: 'image/png' }), 'dress.png')

    const createdRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: createForm,
    })
    assert.equal(createdRes.status, 201)
    const { product } = await createdRes.json()
    assert.equal(product.name, 'Silk Wrap Dress')
    assert.equal(product.price, 195)
    assert.deepEqual(product.sizes, ['XS', 'S', 'M', 'L'])
    assert.match(product.imageUrl, /^\/uploads\/.+\.png$/)
    const uploadedFilePath = path.join(uploadsDir, path.basename(product.imageUrl))
    assert.equal(fs.existsSync(uploadedFilePath), true)

    // 6. Admin edits product price and stock
    const editForm = new FormData()
    editForm.append('name', 'Silk Wrap Dress')
    editForm.append('description', 'Fluid silk midi wrap dress in champagne ivory.')
    editForm.append('price', '210')
    editForm.append('category', 'Dresses')
    editForm.append('sizes', 'S, M, L')
    editForm.append('stock', '4')
    editForm.append('isAvailable', 'true')

    const editedRes = await fetch(`${baseUrl}/api/admin/products/${product.id}`, {
      method: 'PUT',
      headers: { Cookie: adminCookie },
      body: editForm,
    })
    assert.equal(editedRes.status, 200)
    const editedBody = await editedRes.json()
    assert.equal(editedBody.product.price, 210)
    assert.equal(editedBody.product.stock, 4)

    // 7. Public catalogue lists the admin-created product & supports single-product fetch + wishlist
    const catalogueRes = await fetch(`${baseUrl}/api/products?search=${encodeURIComponent('Dresses for women')}`)
    const catalogue = await catalogueRes.json()
    assert.equal(catalogue.products.length, 1)
    assert.equal(catalogue.products[0].id, product.id)

    const mensDressRes = await fetch(`${baseUrl}/api/products?search=${encodeURIComponent('Dresses for men')}`)
    const mensDress = await mensDressRes.json()
    assert.equal(mensDress.products.length, 0)

    const singleProductRes = await fetch(`${baseUrl}/api/products/${product.id}`)
    assert.equal(singleProductRes.status, 200)
    const singleProduct = await singleProductRes.json()
    assert.equal(singleProduct.product.name, 'Silk Wrap Dress')

    const wishAddRes = await fetch(`${baseUrl}/api/wishlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ productId: product.id }),
    })
    assert.equal(wishAddRes.status, 201)
    const wishAddData = await wishAddRes.json()
    assert.equal(wishAddData.items.length, 1)

    // 8. User A adds product to cart, updates quantity, and places order
    const addCartRes = await fetch(`${baseUrl}/api/cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ productId: product.id, size: 'M', quantity: 1 }),
    })
    assert.equal(addCartRes.status, 201)
    const cartAfterAdd = await addCartRes.json()
    assert.equal(cartAfterAdd.totalCount, 1)
    const cartItemId = cartAfterAdd.items[0].id

    const patchCartRes = await fetch(`${baseUrl}/api/cart/${cartItemId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ quantity: 2 }),
    })
    assert.equal(patchCartRes.status, 200)
    const cartAfterPatch = await patchCartRes.json()
    assert.equal(cartAfterPatch.subtotal, 420)

    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ shippingName: 'Alice Smith', shippingAddress: '221B Baker Street, London' }),
    })
    assert.equal(orderRes.status, 201)
    const { order } = await orderRes.json()
    assert.equal(order.totalAmount, 420)
    assert.equal(order.items[0].size, 'M')
    assert.equal(order.items[0].quantity, 2)

    // Stock decremented from 4 to 2 and User A cart cleared
    const afterOrderCatalogue = await (await fetch(`${baseUrl}/api/products`)).json()
    assert.equal(afterOrderCatalogue.products[0].stock, 2)
    const cartAfterOrder = await (await fetch(`${baseUrl}/api/cart`, { headers: { Cookie: cookieA } })).json()
    assert.equal(cartAfterOrder.items.length, 0)

    // 9. User B has isolated cart and orders
    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bob', email: 'bob@example.com', password: 'Password123!' }),
    })
    assert.equal(regB.status, 201)
    const loginB = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'Password123!' }),
    })
    const cookieB = extractCookie(loginB)
    const ordersB = await (await fetch(`${baseUrl}/api/orders`, { headers: { Cookie: cookieB } })).json()
    assert.equal(ordersB.orders.length, 0)

    // 10. Admin deletes product and removes its uploaded image file
    const delRes = await fetch(`${baseUrl}/api/admin/products/${product.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    })
    assert.equal(delRes.status, 200)
    assert.equal(fs.existsSync(uploadedFilePath), false)
    const emptyCatalogue = await (await fetch(`${baseUrl}/api/products`)).json()
    assert.equal(emptyCatalogue.products.length, 0)
  })
})

test('smart search filters accurately across men and women product categories', async () => {
  await withLiveApp(async ({ baseUrl }) => {
    const adminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@closetlyplus.com', password: 'TestAdminPassword123!' }),
    })
    const adminCookie = extractCookie(adminLogin)

    const samples = [
      { name: 'Essential Crew Tee', gender: 'Men', category: 'T-shirts', price: '45' },
      { name: 'Oxford Men Shirt', gender: 'Men', category: 'Shirts', price: '95' },
      { name: 'Selvedge Men Jeans', gender: 'Men', category: 'Jeans', price: '130' },
      { name: 'Derby Men Shoes', gender: 'Men', category: 'Shoes', price: '210' },
      { name: 'Silk Camisole Top', gender: 'Women', category: 'Tops', price: '85' },
      { name: 'High-Rise Women Jeans', gender: 'Women', category: 'Jeans', price: '125' },
      { name: 'Satin Evening Dress', gender: 'Women', category: 'Dresses', price: '180' },
    ]

    for (const s of samples) {
      const form = new FormData()
      form.append('name', s.name)
      form.append('description', `${s.gender} ${s.category} tailored piece.`)
      form.append('price', s.price)
      form.append('gender', s.gender)
      form.append('category', s.category)
      form.append('sizes', 'M, L')
      form.append('stock', '5')
      form.append('image', new Blob([pngSignature], { type: 'image/png' }), 'item.png')
      const res = await fetch(`${baseUrl}/api/admin/products`, { method: 'POST', headers: { Cookie: adminCookie }, body: form })
      assert.equal(res.status, 201)
    }

    const assertions = [
      ['T-shirts for men', ['Essential Crew Tee']],
      ['Shirts for men', ['Oxford Men Shirt']],
      ['Tops for women', ['Silk Camisole Top']],
      ['Jeans for women', ['High-Rise Women Jeans']],
      ['Jeans for men', ['Selvedge Men Jeans']],
      ['Dresses for women', ['Satin Evening Dress']],
      ['Shoes for men', ['Derby Men Shoes']],
      ['Tops for men', []],
    ]

    for (const [query, expectedNames] of assertions) {
      const res = await fetch(`${baseUrl}/api/products?search=${encodeURIComponent(query)}`)
      const { products } = await res.json()
      assert.deepEqual(products.map((p) => p.name), expectedNames, `Query "${query}" mismatch`)
    }
  })
})

test('personalizes catalogue by user gender, allows profile updates, and supports admin order & contact management', async () => {
  await withLiveApp(async ({ baseUrl }) => {
    const adminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@closetlyplus.com', password: 'TestAdminPassword123!' }),
    })
    const adminCookie = extractCookie(adminLogin)

    const catalogueItems = [
      { name: 'Women Linen Shirt', gender: 'Women', category: 'Shirts', price: '110' },
      { name: 'Men Wool Jacket', gender: 'Men', category: 'Outerwear', price: '220' },
      { name: 'Unisex Canvas Tote', gender: 'Unisex', category: 'Bags', price: '95' },
    ]
    const createdProducts = []
    for (const item of catalogueItems) {
      const form = new FormData()
      form.append('name', item.name)
      form.append('description', `${item.gender} ${item.category} crafted piece.`)
      form.append('price', item.price)
      form.append('gender', item.gender)
      form.append('category', item.category)
      form.append('sizes', 'M')
      form.append('stock', '4')
      form.append('image', new Blob([pngSignature], { type: 'image/png' }), 'item.png')
      const res = await fetch(`${baseUrl}/api/admin/products`, { method: 'POST', headers: { Cookie: adminCookie }, body: form })
      assert.equal(res.status, 201)
      createdProducts.push((await res.json()).product)
    }

    // Register user with Women gender preference and sign in
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Maya', email: 'maya@example.com', password: 'Password123!', gender: 'Women' }),
    })
    assert.equal(reg.status, 201)
    const loginMaya = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maya@example.com', password: 'Password123!' }),
    })
    assert.equal(loginMaya.status, 200)
    const userCookie = extractCookie(loginMaya)

    const womenRes = await fetch(`${baseUrl}/api/products`, { headers: { Cookie: userCookie } })
    const womenList = (await womenRes.json()).products.map((p) => p.name).sort()
    assert.deepEqual(womenList, ['Unisex Canvas Tote', 'Women Linen Shirt'])

    // Update profile gender to Men -> should see Men + Unisex
    const patchProfile = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({ name: 'Maya Updated', gender: 'Men' }),
    })
    assert.equal(patchProfile.status, 200)
    const updatedUser = (await patchProfile.json()).user
    assert.equal(updatedUser.gender, 'Men')

    const menRes = await fetch(`${baseUrl}/api/products`, { headers: { Cookie: userCookie } })
    const menList = (await menRes.json()).products.map((p) => p.name).sort()
    assert.deepEqual(menList, ['Men Wool Jacket', 'Unisex Canvas Tote'])

    // User places an order, admin views and updates order status
    const addRes = await fetch(`${baseUrl}/api/cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({ productId: createdProducts[2].id, size: 'M', quantity: 1 }),
    })
    assert.equal(addRes.status, 201)
    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({ shippingName: 'Maya', shippingAddress: '100 Main St, Boston' }),
    })
    assert.equal(orderRes.status, 201)
    const { order } = await orderRes.json()

    const adminOrdersRes = await fetch(`${baseUrl}/api/admin/orders`, { headers: { Cookie: adminCookie } })
    assert.equal(adminOrdersRes.status, 200)
    const adminOrders = (await adminOrdersRes.json()).orders
    assert.equal(adminOrders.length, 1)

    const statusUpdate = await fetch(`${baseUrl}/api/admin/orders/${order.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'Shipped' }),
    })
    assert.equal(statusUpdate.status, 200)
    assert.equal((await statusUpdate.json()).order.status, 'Shipped')

    // Contact info update (admin) & public contact message submission
    const putContact = await fetch(`${baseUrl}/api/admin/contact`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ email: 'studio@closetlyplus.com', phone: '+1-555-0199', address: '42 Mercer St' }),
    })
    assert.equal(putContact.status, 200)

    const getContact = await (await fetch(`${baseUrl}/api/contact`)).json()
    assert.equal(getContact.contactInfo.email, 'studio@closetlyplus.com')
    assert.equal(getContact.contactInfo.phone, '+1-555-0199')

    const msgRes = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Visitor',
        email: 'visitor@example.com',
        subject: 'Styling Question',
        message: 'Hello, can I update my shopping gender preference later?',
      }),
    })
    assert.equal(msgRes.status, 201)
  })
})

test('expanded search phrases, sorting, and repeatable 240+ product database seeding work cleanly', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'closetly-seed-test-'))
  const dbName = path.basename(tempDir).replace(/[^a-zA-Z0-9]/g, '_')
  const uploadsDir = path.join(tempDir, 'uploads')

  const store1 = createStore({ dbName, uploadsDir, seedInitialProducts: true })
  let store2 = null
  try {
    // Admin adds a custom product before simulated restart
    await store1.createProduct({
      name: 'Custom Studio Coat',
      description: 'Existing admin product preserved across restarts.',
      price: 5500,
      gender: 'Women',
      category: 'Jackets',
      sizes: ['M'],
      stock: 5,
      isAvailable: true,
      imageUrl: '/uploads/custom.png',
    })
    const countAfterFirstSeed = (await store1.listProducts({ includeUnavailable: true })).length
    assert.ok(countAfterFirstSeed >= 241, `Expected 240+ seeded products, got ${countAfterFirstSeed}`)
    await store1.close()

    // Simulate server restart: repeatable seeder must not duplicate products or remove existing admin products
    store2 = createStore({ dbName, uploadsDir, seedInitialProducts: true }); await store2.ready
    const countAfterRestart = (await store2.listProducts({ includeUnavailable: true })).length
    assert.equal(countAfterRestart, countAfterFirstSeed)
    const allProducts = await store2.listProducts({ includeUnavailable: true })
    assert.ok(allProducts.some((p) => p.name === 'Custom Studio Coat'))

    // Verify requested search queries against seeded catalogue
    const shirtWomen = await store2.listProducts({ search: 'shirt for women' })
    assert.ok(shirtWomen.length >= 20)
    assert.ok(shirtWomen.every((p) => p.gender === 'Women' && p.category === 'Shirts'))

    const cropTops = await store2.listProducts({ search: 'crop top' })
    assert.ok(cropTops.length >= 20)
    assert.ok(cropTops.every((p) => p.category === 'Crop Tops'))

    const womenJeans = await store2.listProducts({ search: "women's jeans" })
    assert.ok(womenJeans.length >= 20)
    assert.ok(womenJeans.every((p) => p.gender === 'Women' && p.category === 'Jeans'))

    const girlsShoes = await store2.listProducts({ search: "girls' shoes" })
    assert.ok(girlsShoes.length >= 20)
    assert.ok(girlsShoes.every((p) => p.gender === 'Women' && p.category === 'Shoes' && /girl/i.test(p.name)))

    const longSkirts = await store2.listProducts({ search: 'long skirt' })
    assert.ok(longSkirts.length >= 20)
    assert.ok(longSkirts.every((p) => p.category === 'Long Skirts'))

    const girlsSandals = await store2.listProducts({ search: 'Girls sandals' })
    assert.ok(girlsSandals.length >= 20)
    assert.ok(girlsSandals.every((p) => p.gender === 'Women' && p.category === 'Sandals'))

    // Verify sorting options
    const asc = await store2.listProducts({ category: 'Dresses', sort: 'price_asc' })
    for (let i = 1; i < asc.length; i += 1) {
      assert.ok(asc[i].price >= asc[i - 1].price)
    }
    const desc = await store2.listProducts({ category: 'Dresses', sort: 'price_desc' })
    for (let i = 1; i < desc.length; i += 1) {
      assert.ok(desc[i].price <= desc[i - 1].price)
    }
  } finally {
    try { await (store2 || store1).dropDatabase() } catch { /* ignore */ }
    try { await store1.close() } catch { /* already closed */ }
    try { store2?.close() } catch { /* ignore */ }
    try { fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch { /* Windows SQLite lock release */ }
  }
})

test('supports separate user/admin signup, separate sessions, duplicate email checks, role protection, and forgot-password reset', async () => {
  await withLiveApp(async ({ baseUrl }) => {
    // 1. User Sign Up validates and prevents duplicate emails, does not auto-login
    const userReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Clara User', email: 'clara@gmail.com', password: 'UserPass123!', gender: 'Women' }),
    })
    assert.equal(userReg.status, 201)
    assert.equal(userReg.headers.get('set-cookie'), null)
    const userRegJson = await userReg.json()
    assert.equal(userRegJson.message, 'Account created successfully. Please sign in.')
    assert.equal(userRegJson.user.role, 'user')

    const dupUserReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Clara Dup', email: 'clara@gmail.com', password: 'UserPass123!', gender: 'Women' }),
    })
    assert.equal(dupUserReg.status, 409)

    // 2. Admin Sign Up registers admin with name, email, password (no invitation code) & prevents duplicates
    const adminReg = await fetch(`${baseUrl}/api/auth/admin/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Elena Admin', email: 'elena.admin@gmail.com', password: 'AdminPass123!' }),
    })
    assert.equal(adminReg.status, 201)
    assert.equal(adminReg.headers.get('set-cookie'), null)
    const adminRegJson = await adminReg.json()
    assert.equal(adminRegJson.message, 'Admin account created successfully. Please sign in.')
    assert.equal(adminRegJson.user.role, 'admin')

    const dupAdminReg = await fetch(`${baseUrl}/api/auth/admin/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Elena Dup', email: 'elena.admin@gmail.com', password: 'AdminPass123!' }),
    })
    assert.equal(dupAdminReg.status, 409)

    // 3. Separate logins produce separate session cookies that coexist independently
    const userLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'clara@gmail.com', password: 'UserPass123!' }),
    })
    assert.equal(userLoginRes.status, 200)
    const userCookie = extractCookie(userLoginRes)
    assert.ok(userCookie.startsWith('closetly_user_session='))

    const adminLoginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'elena.admin@gmail.com', password: 'AdminPass123!' }),
    })
    assert.equal(adminLoginRes.status, 200)
    const adminCookie = extractCookie(adminLoginRes)
    assert.ok(adminCookie.startsWith('closetly_admin_session='))

    const combinedCookie = `${userCookie}; ${adminCookie}`
    const meBoth = await (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: combinedCookie } })).json()
    assert.equal(meBoth.user.email, 'clara@gmail.com')
    assert.equal(meBoth.user.role, 'user')
    assert.equal(meBoth.admin.email, 'elena.admin@gmail.com')
    assert.equal(meBoth.admin.role, 'admin')

    // Profile update cannot escalate a user's role to admin
    const escalateRes = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({ name: 'Clara Escalate', gender: 'Women', role: 'admin' }),
    })
    assert.equal(escalateRes.status, 200)
    assert.equal((await escalateRes.json()).user.role, 'user')

    // Scoped logout clears only the targeted session
    await fetch(`${baseUrl}/api/auth/admin/logout`, {
      method: 'POST',
      headers: { Cookie: combinedCookie },
    })
    const adminBlockedAfterAdminLogout = await fetch(`${baseUrl}/api/admin/orders`, {
      headers: { Cookie: userCookie },
    })
    assert.equal(adminBlockedAfterAdminLogout.status, 403)

    // 4. Forgot password & reset password flow (user + admin)
    const forgotUser = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'clara@gmail.com', portalRole: 'user' }),
    })
    assert.equal(forgotUser.status, 200)
    const { resetCode } = await forgotUser.json()
    assert.ok(resetCode)

    const resetUserRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'clara@gmail.com',
        code: resetCode,
        newPassword: 'NewUserPass456!',
        portalRole: 'user',
      }),
    })
    assert.equal(resetUserRes.status, 200)

    const oldPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'clara@gmail.com', password: 'UserPass123!' }),
    })
    assert.equal(oldPassLogin.status, 401)

    const newPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'clara@gmail.com', password: 'NewUserPass456!' }),
    })
    assert.equal(newPassLogin.status, 200)

    const forgotAdmin = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'elena.admin@gmail.com', portalRole: 'admin' }),
    })
    assert.equal(forgotAdmin.status, 200)
    const { resetCode: adminResetCode } = await forgotAdmin.json()
    assert.ok(adminResetCode)

    const resetAdminRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'elena.admin@gmail.com',
        code: adminResetCode,
        newPassword: 'NewAdminPass456!',
        portalRole: 'admin',
      }),
    })
    assert.equal(resetAdminRes.status, 200)

    const newAdminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'elena.admin@gmail.com', password: 'NewAdminPass456!' }),
    })
    assert.equal(newAdminLogin.status, 200)
  })
})

test('allows only owner/admin to promote a single existing user to admin while preserving password and records', async () => {
  await withLiveApp(async ({ baseUrl, store }) => {
    // Register two normal users; only one will be promoted
    await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Owner User', email: 'owner.gmail@gmail.com', password: 'OwnerPassword123!', gender: 'Women' }),
    })
    await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Regular Shopper', email: 'regular.shopper@gmail.com', password: 'ShopperPassword123!', gender: 'Men' }),
    })

    const ownerUserLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner.gmail@gmail.com', password: 'OwnerPassword123!' }),
    })
    const ownerUserCookie = extractCookie(ownerUserLogin)

    // Standard user cannot list users or promote themselves
    const forbiddenList = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: ownerUserCookie } })
    assert.equal(forbiddenList.status, 403)
    const usersBefore = await store.listUsers()
    const targetUser = usersBefore.find((u) => u.email === 'owner.gmail@gmail.com')
    const forbiddenPromote = await fetch(`${baseUrl}/api/admin/users/${targetUser.id}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerUserCookie },
      body: JSON.stringify({ role: 'admin' }),
    })
    assert.equal(forbiddenPromote.status, 403)

    // Before promotion, Admin Sign In rejects the user account
    const blockedBefore = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner.gmail@gmail.com', password: 'OwnerPassword123!' }),
    })
    assert.equal(blockedBefore.status, 403)

    // Synthetic test, benchmark, E2E, dummy, and seed admin accounts are excluded from /api/admin/users without deleting DB records
    await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'E2E User', email: 'e2e.user.9999@example.com', password: 'Password123!' }),
    })
    await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bench User', email: 'bench.9999@gmail.com', password: 'Password123!' }),
    })

    // Existing admin promotes ONLY owner.gmail@gmail.com via admin endpoint
    const adminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@closetlyplus.com', password: 'TestAdminPassword123!' }),
    })
    const adminCookie = extractCookie(adminLogin)

    const adminUsersRes = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: adminCookie } })
    assert.equal(adminUsersRes.status, 200)
    const listedEmails = (await adminUsersRes.json()).users.map((u) => u.email)
    assert.ok(listedEmails.includes('owner.gmail@gmail.com'))
    assert.ok(listedEmails.includes('regular.shopper@gmail.com'))
    assert.equal(listedEmails.includes('admin@closetlyplus.com'), false)
    assert.equal(listedEmails.includes('e2e.user.9999@example.com'), false)
    assert.equal(listedEmails.includes('bench.9999@gmail.com'), false)
    assert.equal((await store.listUsers({ includeSystemAndTest: true })).some((u) => u.email === 'e2e.user.9999@example.com'), true)
    const promoteRes = await fetch(`${baseUrl}/api/admin/users/${targetUser.id}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ role: 'admin' }),
    })
    assert.equal(promoteRes.status, 200)
    const promoteJson = await promoteRes.json()
    assert.equal(promoteJson.user.role, 'admin')
    assert.equal(promoteJson.user.id, targetUser.id)

    // Promoted account can sign into Admin Sign In with its original password and access Admin Dashboard APIs
    const promotedAdminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner.gmail@gmail.com', password: 'OwnerPassword123!' }),
    })
    assert.equal(promotedAdminLogin.status, 200)
    const promotedCookie = extractCookie(promotedAdminLogin)
    const adminOrders = await fetch(`${baseUrl}/api/admin/orders`, { headers: { Cookie: promotedCookie } })
    assert.equal(adminOrders.status, 200)

    // Other ordinary users were NOT automatically promoted
    const regularUser = (await store.listUsers()).find((u) => u.email === 'regular.shopper@gmail.com')
    assert.equal(regularUser.role, 'user')

    // CLI helper also promotes cleanly and preserves existing records
    const cliResult = await store.promoteUserToAdminByEmail('regular.shopper@gmail.com')
    assert.equal(cliResult.alreadyAdmin, false)
    assert.equal(cliResult.user.role, 'admin')
  })
})

test('supports user personal information (avatar, phone, DOB), multi-address book with default, order cancellation, and reorder', async () => {
  await withLiveApp(async ({ baseUrl, uploadsDir }) => {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ria User', email: 'ria@gmail.com', password: 'Password123!', gender: 'Women' }),
    })
    assert.equal(regRes.status, 201)
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ria@gmail.com', password: 'Password123!' }),
    })
    const userCookie = extractCookie(loginRes)

    // 1. Personal Information update + Avatar upload & removal
    const futureDobRes = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({ name: 'Ria Verma', gender: 'Women', phone: '+91 9876543210', dateOfBirth: '2099-01-01' }),
    })
    assert.equal(futureDobRes.status, 400)

    const patchProfile = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({ name: 'Ria Verma', gender: 'Women', phone: '+91 98765 43210', dateOfBirth: '1998-05-14' }),
    })
    assert.equal(patchProfile.status, 200)
    const updatedUser = (await patchProfile.json()).user
    assert.equal(updatedUser.phone, '+91 98765 43210')
    assert.equal(updatedUser.dateOfBirth, '1998-05-14')

    const avatarForm = new FormData()
    avatarForm.append('avatar', new Blob([pngSignature], { type: 'image/png' }), 'avatar.png')
    const avatarRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'POST',
      headers: { Cookie: userCookie },
      body: avatarForm,
    })
    assert.equal(avatarRes.status, 200)
    const avatarUser = (await avatarRes.json()).user
    assert.match(avatarUser.avatarUrl, /^\/uploads\/.+\.png$/)
    const avatarFilePath = path.join(uploadsDir, path.basename(avatarUser.avatarUrl))
    assert.equal(fs.existsSync(avatarFilePath), true)

    const removeAvatarRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'DELETE',
      headers: { Cookie: userCookie },
    })
    assert.equal(removeAvatarRes.status, 200)
    assert.equal((await removeAvatarRes.json()).user.avatarUrl, '')
    assert.equal(fs.existsSync(avatarFilePath), false)

    // 2. My Address CRUD + Default Address selection
    const addr1Res = await fetch(`${baseUrl}/api/addresses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({
        label: 'Home',
        fullName: 'Ria Verma',
        phone: '+91 98765 43210',
        street: '12 Indiranagar 100ft Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038',
        country: 'India',
        isDefault: false,
      }),
    })
    assert.equal(addr1Res.status, 201)
    const addr1Data = await addr1Res.json()
    assert.equal(addr1Data.address.isDefault, true)

    const addr2Res = await fetch(`${baseUrl}/api/addresses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({
        label: 'Work',
        fullName: 'Ria Verma',
        phone: '+91 98765 43210',
        street: '45 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        country: 'India',
        isDefault: true,
      }),
    })
    assert.equal(addr2Res.status, 201)
    const addr2Data = await addr2Res.json()
    assert.equal(addr2Data.addresses.length, 2)
    assert.equal(addr2Data.addresses.find((a) => a.id === addr2Data.address.id).isDefault, true)
    assert.equal(addr2Data.addresses.find((a) => a.id === addr1Data.address.id).isDefault, false)

    const setDefault1Res = await fetch(`${baseUrl}/api/addresses/${addr1Data.address.id}/default`, {
      method: 'PATCH',
      headers: { Cookie: userCookie },
    })
    assert.equal(setDefault1Res.status, 200)
    const afterSetDefault1 = (await setDefault1Res.json()).addresses
    assert.equal(afterSetDefault1.find((a) => a.id === addr1Data.address.id).isDefault, true)

    const delAddr1Res = await fetch(`${baseUrl}/api/addresses/${addr1Data.address.id}`, {
      method: 'DELETE',
      headers: { Cookie: userCookie },
    })
    assert.equal(delAddr1Res.status, 200)
    const afterDelete = (await delAddr1Res.json()).addresses
    assert.equal(afterDelete.length, 1)
    assert.equal(afterDelete[0].isDefault, true)

    // 3. My Orders: Cancel eligible order (restoring stock) & Reorder products
    const adminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@closetlyplus.com', password: 'TestAdminPassword123!' }),
    })
    const adminCookie = extractCookie(adminLogin)
    const prodForm = new FormData()
    prodForm.append('name', 'Ivory Silk Blouse')
    prodForm.append('description', 'Tailored silk blouse with mother-of-pearl buttons.')
    prodForm.append('price', '3200')
    prodForm.append('gender', 'Women')
    prodForm.append('category', 'Shirts')
    prodForm.append('sizes', 'S, M')
    prodForm.append('stock', '5')
    prodForm.append('image', new Blob([pngSignature], { type: 'image/png' }), 'blouse.png')
    const prodRes = await fetch(`${baseUrl}/api/admin/products`, { method: 'POST', headers: { Cookie: adminCookie }, body: prodForm })
    assert.equal(prodRes.status, 201)
    const { product } = await prodRes.json()

    await fetch(`${baseUrl}/api/cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({ productId: product.id, size: 'M', quantity: 2 }),
    })
    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({ shippingName: 'Ria Verma', shippingAddress: '45 MG Road, Bengaluru' }),
    })
    assert.equal(orderRes.status, 201)
    const createdOrder = (await orderRes.json()).order
    assert.equal(createdOrder.paymentStatus, 'Pending')

    // Reorder adds items back into user cart cleanly
    const reorderRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}/reorder`, {
      method: 'POST',
      headers: { Cookie: userCookie },
    })
    assert.equal(reorderRes.status, 200)
    const reorderData = await reorderRes.json()
    assert.equal(reorderData.addedCount, 2)
    assert.equal(reorderData.cart.totalCount, 2)

    // Cancel eligible Confirmed order restores stock (from 3 back to 5) and marks Cancelled
    const cancelRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}/cancel`, {
      method: 'POST',
      headers: { Cookie: userCookie },
    })
    assert.equal(cancelRes.status, 200)
    const cancelledOrder = (await cancelRes.json()).order
    assert.equal(cancelledOrder.status, 'Cancelled')
    assert.equal(cancelledOrder.paymentStatus, 'Cancelled')

    const productAfterCancel = (await (await fetch(`${baseUrl}/api/products/${product.id}`)).json()).product
    assert.equal(productAfterCancel.stock, 5)

    // Cancelling already Cancelled or Shipped order is blocked cleanly (400)
    const doubleCancelRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}/cancel`, {
      method: 'POST',
      headers: { Cookie: userCookie },
    })
    assert.equal(doubleCancelRes.status, 400)
  })
})
