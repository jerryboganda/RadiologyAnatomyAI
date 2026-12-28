// The Windows app itself, against the test server.
//   npm run build && node server/dev.mjs try        (leave it running)
//   build the app with STRATA_SERVER=http://127.0.0.1:5191, then: node tests/desktop.mjs path/to/strata.exe
import { chromium } from 'playwright-core'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const exe = process.argv[2], SERVER = 'http://127.0.0.1:5191', PORT = 9444, key = join(process.env.LOCALAPPDATA, 'app.strata.desktop', 'session'), WAIT = +(process.env.WAIT ?? 12_000), run = Date.now().toString(36)
let bad = 0; const say = (ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} desktop: ${what}`) }, nap = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f) => { const t = Date.now(); for (;;) { const v = await Promise.resolve().then(f).catch(() => undefined); if (v || Date.now() - t > WAIT) return v; await nap(150) } }
/** What this computer knows about a window that does not come. */
function why(a) {
  const ask = (c, l) => spawnSync(c, l, { encoding: 'utf8' }).stdout?.trim().replace(/\s+/g, ' ').slice(0, 300) || 'nothing', KEY = 'Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
  return [`app ${a.exitCode === null ? 'still running' : `ended with ${a.exitCode}`}`, `it said ${a.said || 'nothing'}`, `web view ${ask('reg', ['query', `HKLM\\SOFTWARE\\WOW6432Node\\${KEY}`, '/v', 'pv'])}`, `for this person ${ask('reg', ['query', `HKCU\\Software\\${KEY}`, '/v', 'pv'])}`, `running ${ask('tasklist', ['/fi', 'imagename eq msedgewebview2.exe', '/fo', 'csv', '/nh'])}`, `port ${ask('cmd', ['/c', `netstat -ano | findstr ${PORT}`])}`].join('; ')
}
async function open() {
  const a = spawn(exe, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, STRATA_TEST_PORT: String(PORT) } })
  a.said = ''; for (const s of [a.stdout, a.stderr]) s.on('data', (x) => { a.said = (a.said + x).slice(-600) })
  const b = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)); if (!b) throw new Error(`the app window did not open: ${why(a)}`)
  const p = await until(() => b.contexts()[0]?.pages().find((x) => x.url().startsWith('http://strata.localhost'))); if (!p) throw new Error('the app did not load its first page')
  p.setDefaultTimeout(WAIT); p.on('pageerror', (e) => say(false, `page error ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) say(false, `console ${m.text().slice(0, 200)}`) })
  return { p, go: (u) => p.goto(`http://strata.localhost${u}`), async close() { await b.close(); const gone = new Promise((r) => a.once('exit', r)); a.kill(); await gone; await nap(1500) } }
}
if (existsSync(key)) { console.error(`Somebody is signed in to Strata on this computer (${key}). This test signs in and out, so it stops here.`); process.exit(1) }
let x
try {
  x = await open(); await x.go('/signin?new=1'); await x.p.fill('#si-name', 'Desk Test'); await x.p.fill('#si-mail', `desk.${run}@example.edu`); await x.p.fill('#si-pass', 'a quiet anatomy room'); await x.p.getByRole('button', { name: 'Create account' }).first().click(); await x.p.waitForURL(/\/start/)
  say(existsSync(key) && !(await x.p.evaluate(() => document.cookie)), 'an account is made through the app, and the page cannot see the key')
  // a new account answers the three questions first, every other page waits for that
  { const b = (n) => x.p.getByRole('button', { name: n }).first(); await b('Resident or fellow').or(x.p.getByRole('radio', { name: 'Resident or fellow' })).first().click(); await b('Continue').click(); await b('Continue').click(); await b('Make my plan').click(); await x.p.getByRole('heading', { name: 'Today', level: 1 }).waitFor() }
  for (const u of ['/atlas', '/scans/thorax', '/voxel']) { await x.go(u); await x.p.locator('canvas').first().waitFor(); await nap(2500); say(await x.p.locator('[role=alert]').count() === 0, `${u} opens`) }
  say(await x.p.evaluate(() => globalThis.strataOrigin) === SERVER, 'links to share point at the server')
  const before = x.p.url(); await x.p.evaluate(() => { location.href = 'ftp://example.invalid/' }); await nap(500); say(x.p.url() === before, 'the window cannot be led to another site')
  await x.close(); x = await open(); await x.go('/practice'); await x.p.locator('h1').first().waitFor(); say(!/signin/.test(x.p.url()), 'still signed in after closing and opening the app')
  await x.p.evaluate(() => fetch('/api/auth/sign-out', { method: 'POST', headers: { 'x-strata': '1' } })); say(!existsSync(key), 'signing out removes the key from this computer'); await x.close()
} catch (e) { say(false, `${e.message.split('\n').slice(0, 6).join(' | ')} at ${x?.p.url()}: ${(await x?.p.locator('body').innerText({ timeout: 3000 }).catch(() => ''))?.replace(/\s+/g, ' ').slice(0, 300)}`) } finally { rmSync(key, { force: true }) }
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0)
