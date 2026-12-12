import assert from 'node:assert/strict'
import test from 'node:test'
import { apiJson } from './api.js'

test('apiJson reports message-based API errors', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Too many requests.' }), {
    status: 429,
    headers: { 'Content-Type': 'application/json' },
  })

  try {
    await assert.rejects(apiJson('/api/auth/register'), (error) => {
      assert.equal(error.message, 'Too many requests.')
      assert.equal(error.status, 429)
      return true
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('apiJson explains when a non-JSON API endpoint is unavailable', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('<!doctype html><html></html>', {
    status: 404,
    headers: { 'Content-Type': 'text/html' },
  })

  try {
    await assert.rejects(apiJson('/api/auth/register'), (error) => {
      assert.equal(error.message, 'The app server is unavailable or missing this API endpoint (HTTP 404).')
      assert.equal(error.status, 404)
      return true
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})
