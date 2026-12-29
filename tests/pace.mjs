// How smoothly Strata moves on this machine: every frame gets a new movement, and the time from frame to frame is noted.
//   STRATA_URL=… node tests/pace.mjs [scenes]     (default: the test server, node server/dev.mjs try)
//   The screen's own rhythm is switched off, so the numbers say how many frames the machine could make. SYNC=1 keeps it and counts late frames.
//   SIZE=1920x1080, DENSE=2 for a phone or laptop with a fine screen, SLOW=4 for a processor four times slower. It needs a real graphics card.
import { chromium } from 'playwright-core'

const URL0 = process.env.STRATA_URL ?? 'http://127.0.0.1:5191', sync = !!process.env.SYNC, only = process.argv.slice(2), [w, h] = (process.env.SIZE ?? '1440x900').split('x').map(Number), SECS = 4
const b = await chromium.launch({ channel: 'chrome', headless: true, timeout: 90_000, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(sync ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])] })
const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: +(process.env.DENSE ?? 1), colorScheme: 'dark' }), p = await c.newPage(); p.setDefaultTimeout(60_000)
const cdp = await c.newCDPSession(p); await cdp.send('Performance.enable'); const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value
const mail = `pace.${Date.now().toString(36)}@example.edu`, PASS = 'a quiet anatomy room'
await p.goto(`${URL0}/signin?new=1`); await p.fill('#si-name', 'Pace Test'); await p.fill('#si-mail', mail); await p.fill('#si-pass', PASS); await p.getByRole('button', { name: 'Create account' }).click(); await p.waitForURL(/\/start/)
await p.getByRole('button', { name: 'Medical student' }).or(p.getByRole('radio', { name: 'Medical student' })).first().click(); for (const n of ['Continue', 'Continue', 'Make my plan']) await p.getByRole('button', { name: n }).first().click(); await p.waitForURL((u) => u.pathname === '/')

/** Moves something on every frame for a while and returns the gaps between frames in milliseconds. */
const run = (kind, sel) => p.evaluate(({ kind, sel, ms }) => new Promise((done) => {
  const el = sel ? document.querySelector(sel) : document.scrollingElement, r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, gaps = []; let first = 0, last = 0, k = 0, way = 1
  const step = (t) => {
    if (first) gaps.push(t - last); else first = t
    last = t; k++; const a = (t - first) / 500
    if (kind === 'drag') el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 1, clientX: x + Math.sin(a) * r.width * 0.3, clientY: y + Math.sin(a * 0.7) * r.height * 0.2, bubbles: true }))
    else if (kind === 'wheel' || kind === 'pinch') el.dispatchEvent(new WheelEvent('wheel', { deltaY: Math.sin(a * 2) > 0 ? 40 : -40, ctrlKey: kind === 'pinch', clientX: x, clientY: y, bubbles: true, cancelable: true }))
    else { if (el.scrollTop + innerHeight >= el.scrollHeight - 2) way = -1; else if (el.scrollTop <= 0) way = 1; el.scrollTop += way * 24 }
    if (t - first < ms) requestAnimationFrame(step); else done(gaps)
  }
  requestAnimationFrame(step)
}), { kind, sel, ms: SECS * 1000 })
const ready = (s) => p.locator(s).first().waitFor(), rest = (ms) => p.waitForTimeout(ms), film = '.pane canvas', scan = '.scan-canvas'
const SCENES = {
  'atlas turn': ['/atlas', 'canvas', 'drag'], 'atlas zoom': ['/atlas', 'canvas', 'pinch'],
  'scan slices': ['/scans/thorax', scan, 'wheel', 'Axial'], 'scan three planes': ['/scans/thorax', scan, 'wheel'], 'scan zoom': ['/scans/thorax', scan, 'pinch', 'Axial'],
  'film zoom': ['/cases/cxr-001', film, 'pinch'], 'film move': ['/cases/cxr-001', film, 'drag'], 'case list scroll': ['/cases', '', 'scroll'], 'library scroll': ['/library', '', 'scroll'],
}
console.log(`${w}x${h}, ${sync ? 'in step with the screen' : 'as fast as it goes'}\n${'scene'.padEnd(20)}frames/s   middle   95 in 100   worst   over 8.3 ms   over 16.7 ms   page work per frame`)
for (const [n, [url, sel, kind, view]] of Object.entries(SCENES)) {
  if (only.length && !only.some((o) => n.startsWith(o))) continue
  try {
    await p.goto(URL0 + url); if (sel) await ready(sel); if (/scans|cases\//.test(url)) await ready('.scan-host[aria-busy=false]'); if (view) await p.getByRole('radio', { name: view }).click(); await rest(url === '/atlas' ? 9000 : 2500)
    if (process.env.SLOW) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +process.env.SLOW })
    if (kind === 'drag') { const r = await p.locator(sel).first().boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.down() }
    const t = await busy(), g = await run(kind, sel), work = ((await busy()) - t) * 1000; if (kind === 'drag') await p.mouse.up(); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    const s = g.slice(5).sort((a, b) => a - b), at = (q) => s[Math.min(s.length - 1, Math.floor(s.length * q))], over = (m) => `${((100 * s.filter((x) => x > m).length) / s.length).toFixed(1)} %`
    console.log(`${n.padEnd(20)}${((1000 * s.length) / s.reduce((a, x) => a + x, 0)).toFixed(0).padStart(8)}${`${at(0.5).toFixed(1)} ms`.padStart(9)}${`${at(0.95).toFixed(1)} ms`.padStart(12)}${`${s.at(-1).toFixed(0)} ms`.padStart(8)}${over(8.4).padStart(14)}${over(16.8).padStart(15)}${`${(work / g.length).toFixed(2)} ms`.padStart(14)}`)
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/pace-${n.replaceAll(' ', '-')}.png` })
  } catch (e) { console.log(`${n.padEnd(20)}could not be measured: ${String(e.message).split('\n')[0]}`); process.exitCode = 1 }
}
await p.evaluate((x) => fetch('/api/auth/delete', { method: 'POST', headers: { 'content-type': 'application/json', 'x-strata': '1' }, body: JSON.stringify(x) }), { confirm: 'delete' }).catch(() => {}); await b.close()
