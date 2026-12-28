// The live app in a real browser against the real server with a database of its own.
//   npm run build && node server/dev.mjs try     (leave it running)
//   node tests/live.mjs [parts]             (start the test server again before the next full run)
//   SOFT_GL=1 draws without a graphics card; WAIT=45000 is for slow machines
import { chromium } from 'playwright-core'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const URL0 = process.env.STRATA_URL ?? 'http://127.0.0.1:5191', PASS = 'a quiet anatomy room', run = Date.now().toString(36), only = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chrome', headless: true, args: process.env.SOFT_GL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const [w, h] = (process.env.SIZE ?? '1280x820').split('x').map(Number), SIZE = { width: w, height: h }
let bad = 0
const say = (part, ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${part}: ${what}`) }
/** A person at a browser of their own. Page errors count as failures. */
async function person(part, o = {}) {
  const c = await b.newContext({ viewport: SIZE, colorScheme: 'dark', ...o }), p = await c.newPage(); p.setDefaultTimeout(+(process.env.WAIT ?? 12_000))
  p.on('pageerror', (e) => say(part, false, `page error ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET|net::/.test(m.text())) say(part, false, `console ${m.text().slice(0, 200)}`) })
  return { c, p, btn: (n, i = {}) => p.getByRole('button', { name: n, ...i }).first(), at: (r) => p.waitForURL(r), go: (u) => p.goto(URL0 + u), state: () => p.evaluate(() => fetch('/api/state').then((r) => (r.ok ? r.json() : r.status))) }
}
async function signUp(x, name, mail) { await x.go('/signin?new=1'); await x.p.fill('#si-name', name); await x.p.fill('#si-mail', mail); await x.p.fill('#si-pass', PASS); await x.btn('Create account').click(); await x.at(/\/start/) }
async function setUp(x) { await x.btn('Resident or fellow').or(x.p.getByRole('radio', { name: 'Resident or fellow' })).first().click(); await x.btn('Continue').click(); await x.btn('Continue').click(); await x.btn('Make my plan').click(); await x.at((u) => u.pathname === '/'); await x.p.getByRole('heading', { name: 'Today', level: 1 }).waitFor() }
async function signIn(x, mail, pass = PASS) { await x.go('/signin'); await x.p.fill('#si-mail', mail); await x.p.fill('#si-pass', pass); await x.btn('Sign in').click() }
const role = (mail, r) => spawnSync(process.execPath, [join(import.meta.dirname, '../server/dev.mjs'), 'role', mail, r, '--try'], { encoding: 'utf8' }).stdout.includes('done')
const until = async (f, ms = +(process.env.WAIT ?? 8000)) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 120)) } }

/** Fifteen minutes in a moment: coming back to the tab asks for news. */
const back = (x) => x.p.evaluate(() => { const n = performance.now.bind(performance); performance.now = () => n() + 40_000; document.dispatchEvent(new Event('visibilitychange')) })
const shoot = (t) => async (x, n) => { if (process.env.SHOTS) { await x.p.waitForTimeout(500); await x.p.screenshot({ path: `${process.env.SHOTS}/${t}-${n}.png` }) } }
async function pages(t, list, as) {
  const x = await person(t), odd = []; let logs = []; const mail = `${t.toLowerCase()}.${run}@example.edu`; await signUp(x, 'Page Test', mail); if (as) role(mail, as); else await setUp(x)
  x.p.on('request', (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && u.hostname !== '127.0.0.1') logs.push(`outside request ${r.url()}`) }); x.p.on('response', (r) => { if (r.status() >= 400) logs.push(`${r.status()} ${r.url()}`) })
  for (const u of list) {
    logs = []; await x.go(u); await x.p.locator('h1').first().waitFor({ state: 'attached' }).catch(() => logs.push('no heading')); await x.p.waitForTimeout(/atlas|scans\/|voxel|run|cases\/|^\/$/.test(u) ? 1700 : 700)
    logs.push(...await x.p.evaluate(() => { const o = [], w = document.body.innerText; if (document.documentElement.scrollWidth > innerWidth) o.push('wider than the screen'); const m = w.match(/.{0,40}(prototype|simulated|made up|this preview|undefined|NaN|Invalid Date|not connected yet).{0,40}/i); if (m) o.push(`says "${m[0]}"`); for (const i of document.images) if (i.complete && !i.naturalWidth) o.push(`broken image ${i.src}`); if (document.querySelector('[role=alert]')) o.push(`alert: ${document.querySelector('[role=alert]').textContent}`); return o }))
    if (process.env.SHOTS) await x.p.screenshot({ path: `${process.env.SHOTS}/${t}-${String(list.indexOf(u)).padStart(2, '0')}.png` }); if (logs.length) odd.push(`${u}: ${[...new Set(logs)].join(', ')}`)
  }
  say(t, !odd.length, odd.length ? odd.join('\n       ') : `${list.length} pages open cleanly`)
}

const PARTS = {
  async account(t) {
    const mail = `amal.${run}@example.edu`, x = await person(t); await signUp(x, 'Amal Test', mail); await setUp(x)
    const s = await x.state(); say(t, s.me.name === 'Amal Test' && s.me.stage === 'Resident or fellow' && s.onboarded && s.study.days.length > 5, 'sign up and setup are stored')
    say(t, !Object.values(s.own).some((o) => Object.keys(o).length > 1), 'a new account holds no sample work')
    // tick a task, add a card, then look from a second browser
    await x.p.getByRole('checkbox').first().click(); await until(async () => (await x.state()).study.days.some((d) => d.tasks.some((k) => k.done)))
    await x.go('/library/talus'); await x.btn('Add to cards').click(); const n = await until(async () => Object.keys((await x.state()).own.cards).length); say(t, n === 1, 'a card is stored')
    const y = await person(t); await signIn(y, mail); await y.p.getByRole('heading', { name: 'Today', level: 1 }).waitFor(); await y.p.locator('.task.done').first().waitFor()
    await y.go('/practice/cards?all=1'); await y.p.getByText('Talus').first().waitFor(); say(t, true, 'a second browser shows the same task and card')
    // a change there reaches here on the next visit
    await y.go('/account/profile'); await y.p.fill('#ac-n', 'Amal Changed'); await y.btn('Save').click(); await y.p.getByText('Saved').first().waitFor()
    await x.p.reload(); await until(() => x.p.getByRole('button', { name: 'Account, Amal Changed' }).count()); say(t, await x.p.getByRole('button', { name: 'Account, Amal Changed' }).count() === 1, 'a new name arrives on the first browser')
    // sign out keeps nothing behind
    await x.btn('Account, Amal Changed').click(); await x.p.getByRole('menuitem', { name: 'Sign out' }).click(); await x.at(/welcome/); const left = await x.p.evaluate(() => JSON.stringify({ ...localStorage })); say(t, !/amal/i.test(left) && (await x.state()) === 401, 'signing out ends the session and leaves no data in the browser')
    await x.go('/practice'); await x.at(/signin\?next=/); say(t, true, 'pages ask for sign-in afterwards')
  },
  async refusals(t) {
    const mail = `omar.${run}@example.edu`, x = await person(t); await signUp(x, 'Omar Test', mail); const y = await person(t)
    await y.go('/signin?new=1'); await y.p.fill('#si-name', 'Else'); await y.p.fill('#si-mail', mail.toUpperCase()); await y.p.fill('#si-pass', PASS); await y.btn('Create account').click(); await y.p.getByText('There is already an account with this address').waitFor(); say(t, await y.p.locator('#si-mail').evaluate((e) => e === document.activeElement), 'a used address is refused at its field')
    await signIn(y, mail, 'not the password'); await y.p.getByText('That email and password do not match.').waitFor(); say(t, (await y.state()) === 401, 'a wrong password is refused')
    await setUp(x); await x.go('/admin'); await x.at((u) => u.pathname === '/'); await x.go('/review'); await x.at((u) => u.pathname === '/'); say(t, true, 'a learner cannot open staff pages')
    await x.go('/checkout'); await x.p.getByText('Pro is not on sale yet').first().waitFor(); say(t, !(await x.p.locator('#co-num').count()), 'no card details are asked for')
    await x.go('/my-scans'); await x.p.getByText('Your own scans are not available yet').waitFor(); say(t, !(await x.p.locator('input[type=file]').count()), 'the website takes no scans')
    await x.go('/scans'); say(t, !(await x.p.getByText(/preview|prototype/i).count()), 'no preview wording on the scans page')
  },
  async offline(t) {
    const x = await person(t); await signUp(x, 'Noor Test', `noor.${run}@example.edu`); await setUp(x)
    const box = x.p.getByRole('checkbox').first(), on = () => box.getAttribute('aria-checked')
    await x.c.setOffline(true); await box.click(); await x.p.getByRole('button', { name: 'Try again' }).first().waitFor(); say(t, (await on()) === 'false', 'without a connection the tick goes back and says so')
    await x.c.setOffline(false); await x.p.getByRole('button', { name: 'Try again' }).first().click(); await until(async () => (await x.state()).study.days.some((d) => d.tasks.some((k) => k.done))); say(t, (await on()) === 'true', 'try again saves it')
    // the server saved it but the answer got lost: the same request is asked again and counted once
    let lost = 0; const rev = (await x.state()).rev; await x.p.route('**/api/changes', async (r) => { if (!lost++) { await r.fetch(); await r.abort() } else await r.continue() })
    await x.go('/library/femur'); await x.btn('Add to cards').click(); await until(async () => Object.keys((await x.state()).own.cards).length); await x.p.waitForTimeout(900); const s = await x.state()
    say(t, lost >= 2 && Object.keys(s.own.cards).length === 1, `a lost answer is asked again and saved once (${lost} requests, version ${rev} to ${s.rev})`)
    await x.p.unroute('**/api/changes')
    // small things done offline wait and go out later, even after a refresh
    await x.c.setOffline(true); await x.p.evaluate(() => { history.pushState({}, '', '/library/tibia'); dispatchEvent(new PopStateEvent('popstate')) }); await x.p.getByRole('heading', { name: /tibia/i }).first().waitFor(); await until(() => x.p.evaluate(() => (localStorage.getItem('strata.unsent') ?? '').includes('tibia')))
    await x.c.setOffline(false); await x.p.reload(); const got = await until(async () => JSON.stringify((await x.state()).own.recent).includes('tibia')); say(t, !!got, 'a visit made offline is sent after a refresh')
    say(t, await until(() => x.p.evaluate(() => !localStorage.getItem('strata.unsent'))), 'nothing is left waiting')
    // server away when the app opens
    await x.p.route('**/api/session', (r) => r.abort()); await x.p.reload(); await x.p.getByText('The server cannot be reached right now.').waitFor(); await x.p.unroute('**/api/session'); await x.btn('Try again').click(); await x.p.getByRole('heading', { name: /tibia/i }).first().waitFor(); say(t, true, 'opening without a server says so and recovers')
  },
  async reset(t) {
    const mail = `rana.${run}@example.edu`, x = await person(t), y = await person(t); await signUp(x, 'Rana Test', mail); await setUp(x)
    await y.go('/signin'); await y.btn('I forgot my password').click(); await y.p.fill('#si-mail', mail); await y.btn('Send the link').click(); await y.p.getByRole('heading', { name: 'Check your inbox' }).waitFor()
    const dir = join(import.meta.dirname, '../server/.data/mail-try'), find = () => readdirSync(dir).map((f) => join(dir, f)).sort((a, z) => statSync(z).mtimeMs - statSync(a).mtimeMs).map((f) => readFileSync(f, 'utf8')).find((m) => m.includes(mail)), link = (await until(async () => find())).match(/\/signin\?reset=\w+/)[0]
    await y.go(link); await y.p.fill('#si-pass', 'short'); await y.btn('Save and sign in').click(); await y.p.getByText('Use at least 10 characters. You have 5.').waitFor(); await y.p.fill('#si-pass', 'another quiet room'); await y.btn('Save and sign in').click(); await y.at((u) => u.pathname === '/'); await y.p.getByRole('heading', { name: 'Today', level: 1 }).waitFor(); say(t, true, 'the link sets a new password and signs in')
    await x.go('/practice'); await x.at(/signin/); say(t, true, 'the other browser is signed out')
    await x.go(link); await x.p.fill('#si-pass', 'a third quiet room'); await x.btn('Save and sign in').click(); await x.p.getByText('This link has expired or was already used').waitFor(); say(t, true, 'the link works once')
    // address and password from the profile
    await y.go('/account/profile'); await y.p.fill('#ac-e', `new.${mail}`); await y.btn('Save').click(); await y.p.getByText('Enter your password to change the address.').waitFor(); await y.p.fill('#ac-v', 'not this one at all'); await y.btn('Save').click(); await y.p.getByText('This is not your password now.').waitFor(); await y.p.fill('#ac-v', 'another quiet room'); await y.btn('Save').click(); await until(async () => (await y.state()).me.email === `new.${mail}`); say(t, (await y.state()).me.email === `new.${mail}`, 'a new address needs the password')
    await y.p.fill('#ac-p', 'wrong wrong wrong'); await y.p.fill('#ac-q', PASS); await y.btn('Change password').click(); await y.p.getByText('This is not your password now.').waitFor(); await y.p.fill('#ac-p', 'another quiet room'); await y.btn('Change password').click(); await y.p.getByText('Changed', { exact: true }).waitFor(); say(t, true, 'the password changes from the profile')
    await y.btn('Delete').click(); await y.p.fill('#ac-d', 'delete'); await y.btn('Delete for good').click(); await y.at(/welcome/); await signIn(y, `new.${mail}`); await y.p.getByText('That email and password do not match.').waitFor(); say(t, true, 'a deleted account is gone')
  },
  async classes(t) {
    const m = (n) => `${n}.${run}@example.edu`, T = await person(t), L = await person(t), Z = await person(t)
    await Promise.all([signUp(T, 'Tariq Teacher', m('tariq')), signUp(L, 'Lina Learner', m('lina')), signUp(Z, 'Zed Learner', m('zed'))]); await Promise.all([setUp(L), setUp(Z)]); say(t, role(m('tariq'), 'educator'), 'the test teacher has the role')
    const shot = async (x, n) => { if (process.env.SHOTS) { await x.p.waitForTimeout(500); await x.p.screenshot({ path: `${process.env.SHOTS}/${t}-${n}.png`, fullPage: false }) } }
    // make a class and invite: one account, one stranger
    await T.go('/teach'); await T.p.getByText('No classes yet').waitFor(); await T.btn('New class').click(); await T.p.fill('#kl-n', 'Anatomy 1A'); await T.btn('Make the class').click(); await T.at(/\/teach\/k\w+$/); const url = new URL(T.p.url()).pathname, code = (await T.state()).classes[0].code
    await T.btn('Invite students').click(); await T.p.fill('#iv', `Lina <${m('lina')}>\nstranger.${run}@example.edu`); await shot(T, 'invite'); await T.btn('Invite 2').click(); await T.p.getByText('2 invited. Strata cannot send email yet').waitFor(); say(t, (await T.state()).classes[0].students.length === 2, 'a class with two invitations is stored')
    // the invited learner joins from the profile, another one with the code
    await L.go('/'); await L.p.getByText('Invitation', { exact: true }).waitFor(); await L.go('/account/profile'); await L.p.getByText('Tariq Teacher invites you').waitFor(); await shot(L, 'invited'); await L.btn('Join', { exact: true }).click(); await L.btn('Leave', { exact: true }).waitFor()
    await Z.go('/account/profile'); await Z.p.fill('#ac-k', 'aaa111'); await Z.p.press('#ac-k', 'Enter'); await Z.p.getByText('No class has this code').waitFor(); await Z.p.fill('#ac-k', code.toLowerCase().replace('-', ' ')); await Z.p.press('#ac-k', 'Enter'); await Z.btn('Leave', { exact: true }).waitFor(); await shot(Z, 'joined'); say(t, (await Z.state()).classes[0].name === 'Anatomy 1A', 'one joins by invitation, one by code')
    say(t, !JSON.stringify(await Z.state()).includes(m('lina')), 'a learner receives nothing about the others')
    // set work
    await T.go(`${url}/new?region=neck`); const n = T.p.getByRole('slider', { name: 'Questions' }); await n.focus(); await n.press('Home'); await T.btn('Open to the class').click(); await T.at(/\/a\/a\w+$/); await T.p.getByText('No results yet').waitFor(); const page = new URL(T.p.url()).pathname, work = (await T.state()).classes[0].assignments[0]; say(t, work.count === 5 && work.status === 'open', 'an assignment is open')
    // it reaches the learner, who does it
    await L.go('/'); await L.btn('Notifications, 2 unread').waitFor(); await shot(L, 'today'); await L.p.getByRole('link', { name: /Neck practice/ }).click(); await L.at(/practice\/run/)
    for (let i = 0; i < 5; i++) { const o = L.p.locator('.opt').first(), s = L.btn("I don't know"); await s.waitFor({ timeout: 25_000 }); if (await o.count()) await o.click(); else await s.click(); await L.p.getByRole('button', { name: i < 4 ? 'Next' : 'See results' }).click() }
    await L.at(/results\/s/); const mine = (await L.state()).classes[0].assignments[0].results.me, own = Object.values((await L.state()).own.sessions)[0]; say(t, mine.score === Math.round((100 * own.correct) / 5), `the result is handed in (${mine.score}%)`)
    await L.go('/'); await L.p.getByRole('heading', { name: 'Today', level: 1 }).waitFor(); await L.p.waitForTimeout(500); say(t, !(await L.p.getByRole('link', { name: /Neck practice/ }).count()), 'finished work leaves Today')
    // the teacher sees it, and reminds the rest
    await T.go(page); await T.p.getByRole('heading', { name: '1 of 3 finished' }).waitFor(); say(t, own.correct === 5 || (await T.p.getByText('Share who got it wrong').count()) === 1, 'the teacher sees the result and what was missed'); await shot(T, 'results')
    await T.btn('Remind 2').click(); await T.p.getByText('1 student reminded in Strata.').waitFor(); await T.btn('Remind 2').click(); await T.p.getByText('Already reminded within the last hour.').waitFor()
    await Z.go('/account/notifications'); await Z.p.getByText('Reminder: Neck practice').waitFor(); await Z.btn('Mark all as read').click(); say(t, await until(async () => (await Z.state()).notices.every((x) => x.read)), 'a reminder arrives once and can be marked as read')
    // the class list, a student's page, removing with undo
    await T.go(url); await T.p.getByRole('heading', { name: 'Where the class stands' }).waitFor(); await shot(T, 'class'); await T.btn('Zed Learner').click(); await T.btn('Remove from class').click(); await until(async () => (await T.state()).classes[0].students.length === 2); say(t, (await Z.state()).classes.length === 0, 'a removed student loses the class'); await T.btn('Undo').click(); say(t, await until(async () => (await Z.state()).classes.length === 1), 'undo brings the student back')
    // closing while somebody is still answering
    await Z.go(`/practice/run?region=neck&n=5&task=${work.id && url.split('/').pop()}.${work.id}`); await Z.btn("I don't know").waitFor({ timeout: 25_000 }); await T.go(page); await T.btn('More').click(); await T.p.getByRole('menuitem', { name: 'Close it now' }).click(); await T.p.getByText('Closed. Students can no longer').waitFor()
    for (let i = 0; i < 5; i++) { await Z.btn("I don't know").click(); await Z.p.getByRole('button', { name: i < 4 ? 'Next' : 'See results' }).click() } await Z.at(/results\/s/); await Z.go('/account/notifications'); await Z.p.getByText('Not handed in').waitFor(); const z = await Z.state(); say(t, !z.classes[0].assignments[0].results.me && Object.keys(z.own.sessions).length === 1, 'late work is kept as practice and the learner is told')
    // leaving, deleting and undoing
    await Z.go('/account/profile'); await Z.btn('Leave', { exact: true }).click(); await Z.p.getByRole('dialog').getByRole('button', { name: 'Leave' }).click(); await until(async () => !(await Z.state()).classes.length); say(t, (await T.state()).classes[0].students.length === 2, 'a learner can leave')
    await T.go(url); await T.btn('More').click(); await T.p.getByRole('menuitem', { name: 'Delete the class' }).click(); await T.p.getByRole('dialog').getByRole('button', { name: 'Delete the class' }).click(); await T.at(/teach$/); await until(async () => !(await L.state()).classes.length); await T.btn('Undo').click(); await until(async () => (await L.state()).classes.length === 1); say(t, (await T.state()).classes[0].assignments[0].results[(await T.state()).classes[0].students.find((s) => s.name === 'Lina Learner').id].score === mine.score, 'undo brings a deleted class back with its results')
    // others have no way in
    await L.go('/teach'); await L.at((u) => u.pathname === '/'); const no = await L.p.evaluate(async (id) => { const u = (await (await fetch('/api/state')).json()).id; return (await fetch('/api/changes', { method: 'POST', headers: { 'x-strata': '1', 'x-strata-user': u, 'content-type': 'application/json' }, body: JSON.stringify({ key: crypto.randomUUID(), changes: [{ t: 'class', id, v: null }] }) })).status }, url.split('/').pop()); say(t, no === 403, 'a learner cannot change the class')
  },
  // an answer that was already on its way must not undo what was just done
  async race(t) {
    const x = await person(t); await signUp(x, 'Race Test', `race.${run}@example.edu`); await setUp(x); await x.p.getByRole('checkbox').first().waitFor()
    let hold; const held = new Promise((r) => { hold = r }); let caught = 0; await x.p.route('**/api/state*', async (r) => { const a = await r.fetch(); caught++; await held; await r.fulfill({ response: a }) })
    await x.p.evaluate(() => fetch('/api/changes', { method: 'POST', headers: { 'x-strata': '1', 'content-type': 'application/json' }, body: JSON.stringify({ key: crypto.randomUUID(), changes: [{ t: 'prefs', id: '', v: { product: true } }] }) }))
    // coming back to the tab after a while asks for news
    await x.p.evaluate(() => { const n = performance.now.bind(performance); performance.now = () => n() + 40_000; document.dispatchEvent(new Event('visibilitychange')) }); await until(() => caught); await x.p.getByRole('checkbox').first().click(); const on = () => x.p.getByRole('checkbox').first().getAttribute('aria-checked'); const seen = []; const watch = setInterval(async () => { seen.push(await on().catch(() => null)) }, 40); await x.p.waitForTimeout(200); hold(); await x.p.waitForTimeout(1500); clearInterval(watch)
    say(t, caught > 0 && !seen.includes('false') && (await on()) === 'true', `a tick stays while an older answer arrives (${caught} held)`)
    const n = caught; await x.p.waitForTimeout(4000); say(t, caught === n, 'a quiet page asks for nothing more')
  },
  // every learner page, on a new account: opens, one heading, no errors, nothing from elsewhere, no preview wording
  async pagesA(t) { await pages(t, ['/', '/plan', '/atlas', '/atlas?s=supraspinatus-muscle', '/scans', '/scans/thorax', '/my-scans', '/plates', '/plates/119-1', '/library', '/library/supraspinatus-muscle', '/learn', '/physiology', '/physiology/action-potential', '/physiology/pv-loop']) },
  async pagesB(t) { await pages(t, ['/cases', '/cases/glioma', '/voxel', '/practice', '/practice/cards', '/practice/build', '/practice/mistakes', '/practice/run?region=thorax&n=5', '/pricing', '/checkout', '/account/profile', '/account/plan', '/account/settings', '/account/notifications', '/credits', '/nowhere']) },
  async pagesC(t) { await pages(t, ['/admin', '/admin/users', '/admin/content', '/admin/billing', '/admin/log', '/review', '/review?kind=text', '/review/published', '/review/plate-119-1', '/review/plate-101-3', '/review/text-talus', '/review/labels-thorax-3', '/teach', '/scans/brain-deep', '/account/plan'], 'admin') },
  // checking a plate, a text and a scan outline, and what learners get from it
  async review(t) {
    const m = (n) => `${n}.${run}@example.edu`, shot = shoot(t), R = await person(t), S = await person(t), L = await person(t); await Promise.all([signUp(R, 'Rana Reviewer', m('rana')), signUp(S, 'Sami Reviewer', m('sami')), signUp(L, 'Lamia Learner', m('lamia'))]); await setUp(L); role(m('rana'), 'reviewer'); role(m('sami'), 'reviewer')
    const pub = async () => (await (await fetch(`${URL0}/api/session`)).json()).content, is = (x, s) => x.p.locator('.scanv-h .tag', { hasText: s }).waitFor()
    await R.go('/review'); await R.p.getByRole('heading', { name: /^Waiting for you/ }).waitFor(); const n = await R.p.locator('.rq').count(); say(t, n === 24 + 123 + 21, `the queue holds the whole library (${n} items)`); await shot(R, 'queue')
    // a text: edit, look at the change, approve, publish
    await L.go('/library/talus'); await L.p.locator('h1', { hasText: 'Talus' }).waitFor(); await R.go('/library/talus'); await R.p.getByRole('link', { name: 'Check the text' }).click(); await R.at(/review\/text-talus/)
    await R.p.locator('.txt section').first().getByRole('button', { name: 'Edit' }).click(); await R.p.locator('.txt textarea').fill('The ankle bone that carries the leg on the foot.'); await R.p.getByText('Saved', { exact: true }).waitFor(); await R.btn('Done').click(); await R.p.locator('.txt ins').first().waitFor(); await shot(R, 'text')
    await R.btn('Approve').click(); await is(R, 'Approved'); say(t, !(await pub()).text.talus, 'an approved text has not reached anybody'); await R.btn('Publish').click(); await R.p.getByText('Published. Learners see it').waitFor(); say(t, (await pub()).text.talus.is.startsWith('The ankle bone that'), 'a published text is stored for everybody')
    await back(L); await L.p.getByText('The ankle bone that carries').first().waitFor(); say(t, true, 'an open learner page picks it up without a reload'); await shot(L, 'talus'); await R.go('/library/talus'); await R.p.getByText('The ankle bone that carries').first().waitFor()
    // a plate: rename a landmark, and one without enough of them
    await R.go('/review/plate-119-1'); await R.p.locator('.lm .lrow').first().click(); await R.btn('Rename').click(); await R.p.locator('.nb input').fill('Checked landmark'); await R.p.locator('.nb input').press('Escape'); await R.p.getByText('Saved', { exact: true }).waitFor(); await shot(R, 'plate')
    // meanwhile somebody else decides first
    await S.go('/review/plate-119-1'); await S.p.getByText('Checked landmark').first().waitFor(); await S.btn('Approve').click(); await is(S, 'Approved'); await R.btn('Approve').click(); await R.p.getByText('Somebody else decided on this').waitFor(); say(t, true, 'two reviewers cannot decide the same step'); await S.btn('Publish').click(); await S.p.getByText('Published. Learners see it').waitFor(); await L.go('/plates/119-1'); await L.p.getByText('Checked landmark').first().waitFor(); say(t, !(await L.p.getByRole('link', { name: 'Check' }).count()), 'learners see the corrected plate and no review link')
    await S.btn('Take down').click(); await S.p.getByText('Learners no longer see this version.').waitFor(); await until(async () => !(await pub()).pins['119-1']); say(t, !(await pub()).pins['119-1'], 'taking it down brings the original back'); await S.p.locator('.toast').getByRole('button', { name: 'Undo' }).last().click(); say(t, !!(await until(async () => (await pub()).pins['119-1'])), 'undo publishes it again')
    await R.go('/review/plate-101-3'); await R.btn('Approve').click(); await R.p.getByText('Place at least 5 landmarks').waitFor(); await R.btn('Ask for changes instead').click(); await R.btn('Send back').click(); await R.at(/review$/); await R.p.getByRole('heading', { name: /^Changes asked/ }).waitFor(); say(t, true, 'a plate without landmarks can only be sent back')
    // two reviewers on one text: the second to save is told, and neither loses a word
    const page = '/review/text-liver', first = (x) => x.p.locator('.txt section').first(), write = async (x, s) => { if (!(await x.p.locator('.txt textarea').count())) await first(x).getByRole('button', { name: 'Edit' }).click(); await x.p.locator('.txt textarea').first().fill(s) }, clash = (x) => x.p.getByRole('dialog', { name: 'Somebody else changed this' })
    await Promise.all([R.go(page), S.go(page)]); await Promise.all([first(R).waitFor(), first(S).waitFor()]); await write(R, 'Words from Rana about the liver.'); await R.p.getByText('Saved', { exact: true }).waitFor(); await write(S, 'Words from Sami about the liver.'); await clash(S).waitFor(); say(t, await clash(S).getByText('Rana Reviewer').count() > 0, 'the second to save is told who was first'); await shot(S, 'clash')
    await clash(S).getByRole('button', { name: 'See their work' }).click(); await S.p.locator('.txt').getByText('Rana').first().waitFor(); await S.p.getByRole('radio', { name: 'History' }).click(); await S.p.getByText('Set aside').waitFor(); say(t, true, 'their work comes on screen and the other version is kept under History'); await shot(S, 'shelf')
    await S.btn('Put it back').first().click(); await S.p.getByText('That version is back.').waitFor(); await S.p.locator('.txt').getByText('Sami').first().waitFor(); await write(R, 'Rana again, after Sami.'); await clash(R).waitFor(); await clash(R).getByRole('button', { name: 'Keep mine' }).click(); await clash(R).waitFor({ state: 'hidden' }); say(t, !!(await until(async () => (await R.p.evaluate(() => fetch('/api/reviews').then((r) => r.json()))).find((r) => r.id === 'text-liver')?.text?.is === 'Rana again, after Sami.')), 'keeping mine saves it on top, once the other one has been seen')
    // a page says who checked it, and publishing alone does not count
    say(t, !(await L.p.getByText('Checked by a radiologist').count()) && !Object.keys((await pub()).checked).length, 'nothing reads as checked by a radiologist')
    // a scan outline, reached from the scan
    await R.go('/scans/thorax?l=3'); await R.p.getByRole('link', { name: 'Check this outline' }).click(); await R.at(/labels-thorax-3/); await R.p.locator('.lb input').nth(2).waitFor(); await R.p.waitForTimeout(1500); await R.btn('Comments').or(R.p.getByRole('radio', { name: /Comments/ })).first().click(); await R.p.getByRole('textbox', { name: 'Comment' }).fill('Clean edge here'); await R.btn('Comment', { exact: true }).click(); await R.p.locator('.cm .chip').waitFor(); await R.p.getByRole('radio', { name: 'Checks' }).click()
    for (const i of [0, 1, 2]) await R.p.locator('.lb input').nth(i).check(); await R.p.getByText('Saved', { exact: true }).waitFor(); await R.btn('Approve').click(); await is(R, 'Approved'); await shot(R, 'outline'); await R.go('/review?kind=labels'); say(t, (await until(() => R.p.locator('.rq').count())) === 1, 'a checked outline joins the list, with its comment')
    say(t, !JSON.stringify([await L.state(), await pub()]).includes('Clean edge'), 'comments never reach learners')
  },
  async admin(t) {
    const m = (n) => `${n}.${run}@example.edu`, shot = shoot(t), A = await person(t, { permissions: ['clipboard-read', 'clipboard-write'] }), U = await person(t), N = await person(t); await Promise.all([signUp(A, 'Aida Admin', m('aida')), signUp(U, 'Umar User', m('umar'))]); await setUp(U); say(t, role(m('aida'), 'admin'), 'the test admin has the role')
    const log = () => A.p.evaluate(() => fetch('/api/admin/log').then((r) => r.json())), row = (n) => A.p.getByRole('row', { name: new RegExp(n) }).getByRole('button', { name: new RegExp(n) })
    await A.go('/admin'); await A.p.getByRole('heading', { name: 'Needs a decision' }).waitFor(); await shot(A, 'overview'); await A.go(`/admin/users?q=${run}`); await row('Umar User').click(); await A.p.selectOption('#us-p', 'Pro'); await A.btn('Save changes').click(); await A.p.getByText('Changed plan to Pro: Umar User.').waitFor(); say(t, (await U.state()).plan === 'Pro', 'a plan given by an admin is stored')
    await back(U); await U.go('/account/plan'); await U.p.getByText('Pro is on').waitFor(); await shot(U, 'plan'); await U.go('/scans/aorta'); await U.btn('Structures').waitFor(); say(t, true, 'Pro opens for that person without a price or a date')
    await row('Umar User').click(); await A.p.selectOption('#us-r', 'educator'); await A.btn('Save changes').click(); await A.p.getByText('Changed role to educator: Umar User.').waitFor(); await U.go('/'); await U.at(/teach/); await A.btn('Undo').last().click(); say(t, await until(async () => (await U.state()).role === 'learner'), 'a new role opens its pages, and undo takes it back')
    await A.go(`/admin/users?q=${run}`); await row('Aida Admin').click(); await A.p.getByText('This is your own account').waitFor(); say(t, !(await A.p.locator('#us-r').count()), 'nobody edits their own account'); await A.btn('Close').click()
    // suspended means out at once
    await A.go(`/admin/users?q=${run}`); await row('Umar User').click(); await A.p.getByRole('dialog').getByRole('button', { name: 'Suspend' }).click(); await A.p.getByText('Suspended account: Umar User.').waitFor(); await U.go('/practice'); await U.at(/signin/); await signIn(U, m('umar')); await U.p.getByText('This account is suspended.').waitFor(); await row('Umar User').click(); await A.p.getByRole('dialog').getByRole('button', { name: 'Reinstate' }).click(); await A.p.getByText('Reinstated account: Umar User.').waitFor(); await U.btn('Sign in').click(); await U.p.getByRole('heading', { name: 'Today', level: 1 }).waitFor(); say(t, true, 'a suspended person is out at once and can come back')
    // an invitation
    await A.go('/admin/users'); await A.btn('Invite', { exact: true }).click(); await A.p.fill('#nu-n', 'Nora New'); await A.p.fill('#nu-e', m('nora')); await A.p.selectOption('#nu-r', 'reviewer'); await A.btn('Make the invitation').click(); const link = await until(() => A.p.locator('#nu-l').inputValue()); await shot(A, 'invited'); await A.btn('Copy the link').click(); say(t, (await A.p.evaluate(() => navigator.clipboard.readText())) === link, 'an invitation gives a link to pass on')
    await A.p.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).last().click(); await N.p.goto(link.replace(/^https?:\/\/[^/]+/, URL0)); await N.p.getByRole('heading', { name: 'Welcome to Strata' }).waitFor(); await shot(N, 'welcome'); await N.p.fill('#si-pass', PASS); await N.btn('Save and sign in').click(); await N.at(/\/review$/); await N.p.locator('.rq').first().waitFor(); say(t, true, 'the invited reviewer chooses a password and lands on the queue')
    // hiding a scan
    await A.go('/admin/content'); await A.p.getByRole('switch', { name: /Chest CT with contrast/ }).click(); await until(async () => (await log()).some((x) => x.action === 'Hid scan')); await shot(A, 'content'); await U.go('/scans/thorax'); await U.p.getByText('This scan is being checked').waitFor(); await A.p.getByRole('switch', { name: /Chest CT with contrast/ }).click(); await until(async () => (await log())[0].action === 'Showed scan'); await U.go('/scans/thorax'); await U.btn('Structures').waitFor(); say(t, true, 'a hidden scan closes for learners and comes back')
    await A.go('/admin/users'); const file = A.p.waitForEvent('download'); await A.btn('Download').click(); await file; await until(async () => (await log())[0].action === 'Exported user list'); await A.go('/admin/log'); await A.p.locator('.log').first().waitFor(); const l = await log(); await shot(A, 'log'); say(t, ['Changed plan to Pro', 'Changed role to educator', 'Changed role to learner', 'Suspended account', 'Reinstated account', 'Invited person', 'Hid scan', 'Showed scan', 'Exported user list'].every((a) => l.some((x) => x.action === a && x.who === 'Aida Admin')), `every step is in the log (${l.length} entries)`)
    say(t, (await U.p.evaluate(() => fetch('/api/admin/people').then((r) => r.status))) === 403 && (await N.p.evaluate(() => fetch('/api/admin/people').then((r) => r.status))) === 403, 'learners and reviewers cannot list people')
  },
  // a whole case: two misses, the answer, the cards, and a visitor who makes an account afterwards
  async cases(t) {
    const shot = shoot(t), look = async (x, id) => { await x.go(`/cases/${id}`); await x.p.locator('.pane .scan-host[aria-busy=false]').waitFor(); await x.p.locator('.pane canvas').first().waitFor() }
    const miss = async (x) => { const b = await x.p.locator('.pane canvas').first().boundingBox(); await x.p.mouse.click(b.x + b.width / 2, b.y + b.height * 0.06); await x.btn('Check my mark').click() }
    const wrong = async (x) => { await x.btn('Check my mark').click(); await x.p.getByText('Tap the picture to place a mark first').waitFor(); await miss(x); await x.p.locator('.case-say', { hasText: /One more try|once more/ }).waitFor(); await miss(x); await x.p.getByText('Most likely diagnosis').waitFor() }
    const mail = `nour.${run}@example.edu`, x = await person(t); await signUp(x, 'Nour Test', mail); await setUp(x); await look(x, 'glioma'); await shot(x, 'look'); const sent = await x.p.evaluate(() => fetch('/api/session').then((r) => r.text())); say(t, !/High-grade glioma/.test(sent) && !(await x.p.content()).includes('High-grade glioma'), 'the answer is nowhere before it is asked for')
    await wrong(x); await shot(x, 'think'); await x.btn('Commit to it').click(); await x.p.getByText('Pick the diagnosis you would defend').waitFor(); await x.p.getByRole('radio', { name: 'Meningioma' }).check(); await x.p.getByRole('radio', { name: 'Fairly sure' }).click(); await x.btn('Commit to it').click(); await x.p.locator('.case-sc').waitFor(); await shot(x, 'answer')
    const own = await until(async () => { const o = (await x.state()).own; return o.cases.glioma && o }); say(t, own.cases.glioma.score < 40 && Object.keys(own.cards).length === 3, `a miss is marked and becomes cards (${own.cases.glioma.score}%, ${Object.keys(own.cards).length} cards)`); say(t, await x.p.getByText('Reviewed by AI').count() === 1 && await x.p.getByText('Checked by a radiologist').count() === 0, 'an AI review is shown as one')
    await x.p.getByRole('link', { name: 'Review them' }).click(); await x.btn('Show the answer').waitFor(); await x.p.locator('.run-s .scan-host[aria-busy=false]').waitFor(); await shot(x, 'card'); await x.btn('Show the answer').click(); await x.p.getByRole('link', { name: 'Read the case again' }).waitFor(); say(t, true, 'the card comes back with its picture')
    // left in the middle, then opened again
    const second = (await x.p.evaluate(() => fetch('/api/session').then((r) => r.json()))).content.cases[1].id; await look(x, second); await miss(x); await x.p.locator('.case-say', { hasText: /One more try|once more/ }).waitFor(); await look(x, second); await x.p.locator('.case-say', { hasText: /One more try|once more/ }).waitFor(); say(t, true, 'a case goes on where it was left')
    // tools by keyboard
    await x.p.locator('.pane canvas').first().focus(); await x.p.keyboard.press('w'); await x.p.locator('[aria-label="Brightness and contrast"][aria-pressed=true]').waitFor(); await x.p.keyboard.press('Escape'); await x.p.locator('[aria-label="Browse"][aria-pressed=true]').waitFor(); say(t, true, 'tools answer to the keyboard')
    const v = await person(t); await v.go('/welcome'); await v.btn('Look around first').click(); await v.at(/atlas/); await look(v, 'glioma'); await wrong(v); await v.p.getByRole('radio', { name: 'Meningioma' }).check(); await v.btn('Commit to it').click(); await v.p.locator('.case-sc').waitFor(); await v.go('/practice/cards?all=1'); await v.p.locator('.res-l li').nth(2).waitFor(); say(t, true, 'a visitor gets cards too')
    await v.go('/account/profile'); await v.p.getByRole('link', { name: 'Create a free account' }).first().click(); await v.p.fill('#si-name', 'Vera Case'); await v.p.fill('#si-mail', `vcase.${run}@example.edu`); await v.p.fill('#si-pass', PASS); await v.btn('Create account').click(); await v.at(/start/); const kept = await until(async () => { const o = (await v.state()).own; return o?.cases?.glioma && Object.keys(o.cards).length === 3 && o }); say(t, !!kept, 'the case and its cards move into the new account')
  },
  async guest(t) {
    const x = await person(t); await x.go('/welcome'); await x.btn('Look around first').click(); await x.at(/atlas/); await x.go('/library/talus'); await x.btn('Add to cards').click(); await x.p.waitForTimeout(400); await x.p.reload(); await x.go('/practice/cards?all=1'); await x.p.getByText('Talus').first().waitFor(); say(t, (await x.state()) === 401, 'a visitor keeps a card in this browser only')
    await x.go('/'); await x.p.getByRole('heading', { name: 'Today', level: 1 }).waitFor(); say(t, (await x.p.locator('.task').count()) > 0 || (await x.p.getByText('A day off').count()) > 0, 'a visitor has a plan')
    await x.go('/account/profile'); await x.p.getByText('You are looking around without an account').waitFor(); await x.p.getByRole('link', { name: 'Create a free account' }).first().click(); await x.p.fill('#si-name', 'Vera Test'); await x.p.fill('#si-mail', `vera.${run}@example.edu`); await x.p.fill('#si-pass', PASS); await x.btn('Create account').click(); await x.at(/start/); await setUp(x)
    const n = await until(async () => Object.keys((await x.state()).own.cards).length); say(t, n === 1, 'the card moves into the new account'); say(t, !(await x.p.evaluate(() => localStorage.getItem('strata.guest'))), 'the visitor copy is removed')
  },
}
const t0 = Date.now()
await Promise.all(Object.entries(PARTS).filter(([k]) => !only.length || only.includes(k)).map(async ([k, f]) => { try { await f(k) } catch (e) { say(k, false, e.message.split('\n').slice(0, 6).join(' | ')) } }))
await b.close(); console.log(`${bad ? `${bad} FAILED` : 'all passed'} in ${((Date.now() - t0) / 1000).toFixed(0)} s`); process.exit(bad ? 1 : 0)
