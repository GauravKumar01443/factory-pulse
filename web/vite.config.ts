import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { defineConfig } from 'vite'

// The hosted demo reads a snapshot file. With VITE_API_URL set the client signs in and reads the API instead.
const empty = new URL('./src/lib/empty.ts', import.meta.url).pathname
const snapshot = '../backend/artifacts/dataset.json'

export default defineConfig(({ mode }) => {
  if (!process.env.VITE_API_URL && existsSync(snapshot)) {
    mkdirSync('public/data', { recursive: true })
    cpSync(snapshot, 'public/data/dataset.json')
  }
  return {
    base: './',
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@shared': new URL('../shared', import.meta.url).pathname, html2canvas: empty, dompurify: empty, canvg: empty } },
    server: { fs: { allow: ['..'] } },
    build: { rollupOptions: { output: { entryFileNames: 'assets/app.js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' } }, chunkSizeWarningLimit: 1200, sourcemap: mode === 'debug' },
  }
})
