import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

const projectRoot = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, projectRoot, 'PORT')

  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api': `http://localhost:${PORT || '3001'}`,
        '/uploads': `http://localhost:${PORT || '3001'}`,
      },
    },
  }
})
