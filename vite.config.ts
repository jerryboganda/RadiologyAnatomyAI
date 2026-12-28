import { createReadStream, existsSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'
import solid from 'vite-plugin-solid'
import type { Plugin } from 'vite'

// __PREVIEW__ gates every review-only control (role switcher, scenarios, reset).
// `npm run dev` and `npm run build:preview` include them; `npm run build` compiles them out.
/** Sample people, the review controls and the simulated voice may not reach a real build. If any of their code does, the build stops. */
const SAMPLE = /(src\/(lib\/(seed|mockcases)\.ts|ui\/preview\.tsx|tutor\/Voice\.tsx)|cases\/pack\/.+\.json)$/
const noSamples: Plugin = {
  name: 'no-samples', apply: (_c, e) => e.command === 'build' && e.mode === 'production',
  generateBundle(_o, bundle) { for (const c of Object.values(bundle)) if (c.type === 'chunk') for (const [id, m] of Object.entries(c.modules)) if (SAMPLE.test(id.replaceAll('\\', '/').split('?')[0]!) && m.renderedLength) this.error(`${id} would be shipped in ${c.fileName}`) },
}
/** The preview has no server, so it reads the answers and pictures of the cases from their folder. */
const caseFiles = (use: { use: (f: (q: IncomingMessage, r: ServerResponse, next: () => void) => void) => void }) => use.use((q, r, next) => {
  const p = /^\/(?:cases\/(scans\/[\w-]+\/[\w.-]+)|api\/(media\/[\w-]+\/[\w.-]+))(?:\?.*)?$/.exec(q.url ?? ''), f = p && join(import.meta.dirname, 'cases', p[1] ?? p[2]!); if (!f || !existsSync(f)) { next(); return }
  r.setHeader('content-type', { webp: 'image/webp', jpg: 'image/jpeg', json: 'application/json' }[f.split('.').at(-1)!] ?? 'application/octet-stream'); createReadStream(f).pipe(r)
})
const cases: Plugin = { name: 'case-files', configureServer(s) { caseFiles(s.middlewares) }, configurePreviewServer(s) { caseFiles(s.middlewares) } }
export default defineConfig(({ mode }) => ({
  plugins: [solid(), noSamples, ...(mode === 'production' ? [] : [cases])],
  define: { __PREVIEW__: JSON.stringify(mode !== 'production') },
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
  preview: { host: '127.0.0.1', port: 5181, strictPort: true },
  worker: { format: 'es' },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  build: { target: 'es2023', outDir: mode === 'preview' ? 'dist-preview' : 'dist', chunkSizeWarningLimit: 900 },
}))
