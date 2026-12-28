import { defineConfig } from 'vitest/config'
import solid from 'vite-plugin-solid'
import type { Plugin } from 'vite'

// __PREVIEW__ gates every review-only control (role switcher, scenarios, reset).
// `npm run dev` and `npm run build:preview` include them; `npm run build` compiles them out.
/** Sample people, the review controls and the simulated voice may not reach a real build. If any of their code does, the build stops. */
const SAMPLE = /src\/(lib\/seed\.ts|ui\/preview\.tsx|tutor\/Voice\.tsx)$/
const noSamples: Plugin = {
  name: 'no-samples', apply: (_c, e) => e.command === 'build' && e.mode === 'production',
  generateBundle(_o, bundle) { for (const c of Object.values(bundle)) if (c.type === 'chunk') for (const [id, m] of Object.entries(c.modules)) if (SAMPLE.test(id.replaceAll('\\', '/').split('?')[0]!) && m.renderedLength) this.error(`${id} would be shipped in ${c.fileName}`) },
}
export default defineConfig(({ mode }) => ({
  plugins: [solid(), noSamples],
  define: { __PREVIEW__: JSON.stringify(mode !== 'production') },
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
  preview: { host: '127.0.0.1', port: 5181, strictPort: true },
  worker: { format: 'es' },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  build: { target: 'es2023', outDir: mode === 'preview' ? 'dist-preview' : 'dist', chunkSizeWarningLimit: 900 },
}))
