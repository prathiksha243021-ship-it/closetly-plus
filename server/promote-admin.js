import { config } from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStore } from './db.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
config({ path: path.join(projectRoot, '.env') })

const args = process.argv.slice(2).filter((arg) => arg !== '--')
const rawEmail = args[0] ? String(args[0]).trim() : ''

const store = createStore({
  adminEmail: process.env.ADMIN_EMAIL || 'admin@closetlyplus.com',
  adminPassword: process.env.ADMIN_PASSWORD || 'ClosetlyAdmin2026!',
  seedInitialProducts: false,
})

try {
  await store.ready
  if (!rawEmail || rawEmail === '--list') {
    const users = await store.listUsers()
    console.log('Usage: npm run promote-admin -- <email>')
    console.log('\nRegistered accounts:')
    for (const account of users) {
      console.log(`- ${account.email} (${account.name}) -> role: ${account.role}`)
    }
    process.exitCode = rawEmail === '--list' ? 0 : 1
  } else {
    const result = await store.promoteUserToAdminByEmail(rawEmail)
    if (result.alreadyAdmin) {
      console.log(`Account "${result.user.email}" (${result.user.name}) already has role: admin.`)
    } else {
      console.log(`Promoted "${result.user.email}" (${result.user.name}) from "${result.previousRole}" to "admin".`)
      console.log('Existing password, orders, and account history were preserved.')
      console.log('You can now sign in via Admin Sign In at http://localhost:5173/admin/login.')
    }
  }
} catch (error) {
  console.error('Promotion failed:', error.message)
  process.exitCode = 1
} finally {
  await store.close()
}
