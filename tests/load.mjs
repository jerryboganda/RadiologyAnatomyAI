// Many people at once against a server that is not the public one. Needs only Node.
//   node tests/load.mjs http://127.0.0.1:5199 [people] [seconds]
// Everybody signs up, then does something every eight seconds on average: looks for news, saves, opens a case and answers it, opens a picture.
const [base = 'http://127.0.0.1:5199', people = '1000', secs = '120'] = process.argv.slice(2), N = +people, T = +secs, run = Date.now().toString(36)
const took = {}, bad = {}; const wait = (ms) => new Promise((r) => setTimeout(r, ms)), pick = (l) => l[Math.floor(Math.random() * l.length)]
const at = (l, p) => { const s = [...l].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]) : 0 }
async function ask(x, name, path, body, keep = true) {
  const t = performance.now(); let r, d
  try { r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-strata': '1', 'x-forwarded-for': x.ip, ...(x.id ? { 'x-strata-user': x.id } : {}), ...(x.cookie ? { cookie: x.cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) }); d = await r.arrayBuffer() } catch (e) { (bad[name] ??= {})[e.name] = (bad[name][e.name] ?? 0) + 1; return }
  if (keep) (took[name] ??= []).push(performance.now() - t); if (r.status >= 400) { (bad[name] ??= {})[r.status] = (bad[name][r.status] ?? 0) + 1; return }
  const c = r.headers.get('set-cookie'); if (c) x.cookie = c.split(';')[0]
  return r.headers.get('content-type')?.includes('json') ? JSON.parse(Buffer.from(d).toString()) : d
}
const all = Array.from({ length: N }, (_, i) => ({ i, ip: `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}` })); let cases = [], next = 0
const t0 = performance.now(); await Promise.all(Array.from({ length: 6 }, async () => { while (next < N) { const x = all[next++], s = await ask(x, 'sign up', '/api/auth/sign-up', { name: `Load ${x.i}`, mail: `load.${run}.${x.i}@example.edu`, pass: 'a quiet anatomy room' }); if (!s) continue; const u = s.user ?? s; x.id = u.id; x.rev = u.rev; x.seen = u.content?.rev ?? 0; cases = u.content?.cases ?? cases } }))
const ready = all.filter((x) => x.id); console.log(`${ready.length} of ${N} people signed up in ${Math.round((performance.now() - t0) / 1000)} s, ${cases.length} cases`)
const films = cases.filter((c) => c.modality === 'X-ray').map((c) => c.id)
async function act(x) {
  const k = Math.random()
  if (k < 0.3) await ask(x, 'news', `/api/state?rev=${x.rev}&content=${x.seen}`)
  else if (k < 0.4) await ask(x, 'open the app', '/api/session')
  else if (k < 0.65) { const a = await ask(x, 'save', '/api/changes', { key: crypto.randomUUID(), changes: [{ t: 'prefs', id: '', v: { product: Math.random() < 0.5 } }] }); if (a) x.rev = a.rev }
  else if (k < 0.9) { const r = await ask(x, 'open a case', `/api/cases/${pick(films)}/start`, {}); if (!r) return; const m = r.studies[0].media; if (m) await ask(x, 'picture', `/api/media/${m.id}/f0.${m.meta.ext}`); await wait(1500); const l = await ask(x, 'mark', `/api/attempts/${r.attempt}/look`, { none: true }); if (!l?.think) return; await wait(1500); await ask(x, 'decide', `/api/attempts/${r.attempt}/decide`, { signs: l.think.signs.length ? [0] : [], dx: 0, also: [], next: l.think.next.length ? 0 : null, text: 'Consolidation on the left. No effusion.', sure: 2 }) }
  else await ask(x, 'page', '/')
}
const end = performance.now() + T * 1000; let busy = 0
await Promise.all(ready.map(async (x) => { await wait(Math.random() * 8000); while (performance.now() < end) { busy++; await act(x); await wait(-Math.log(1 - Math.random()) * 8000 * 0.9 + 400) } }))
const api = Object.entries(took).filter(([k]) => !['sign up', 'picture', 'page'].includes(k)).flatMap(([, l]) => l), n = Object.entries(took).filter(([k]) => k !== 'sign up').reduce((s, [, l]) => s + l.length, 0)
for (const [k, l] of Object.entries(took)) console.log(`${k.padEnd(13)} ${String(l.length).padStart(6)}   half ${String(at(l, 0.5)).padStart(5)} ms   95 of 100 ${String(at(l, 0.95)).padStart(5)} ms   99 of 100 ${String(at(l, 0.99)).padStart(5)} ms`)
console.log(`${ready.length} people for ${T} s, ${Math.round(n / T)} requests a second`); console.log(`answers of the API: 95 of 100 under ${at(api, 0.95)} ms`); console.log(`failed: ${JSON.stringify(bad)}`)
process.exit(at(api, 0.95) < 300 && !Object.keys(bad).length ? 0 : 1)
