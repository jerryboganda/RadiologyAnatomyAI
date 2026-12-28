import { defineConfig } from 'vitest/config'
import solid from 'vite-plugin-solid'

// __PREVIEW__ gates every review-only control (role switcher, scenarios, reset).
// `npm run dev` and `npm run build:preview` include them; `npm run build` compiles them out.
export default defineConfig(({ mode }) => ({
  plugins: [solid()],
  define: { __PREVIEW__: JSON.stringify(mode !== 'production') },
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
  preview: { host: '127.0.0.1', port: 5181, strictPort: true },
  worker: { format: 'es' },
  test: { environment: 'node' },
  build: { target: 'es2023', outDir: mode === 'preview' ? 'dist-preview' : 'dist', chunkSizeWarningLimit: 900 },
}))
