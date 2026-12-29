/** The real door to the server. Used in every build except the preview; it never falls back to made-up data. */
import { batch, createSignal } from 'solid-js'
import { produce, reconcile, unwrap } from 'solid-js/store'
import { raw, setFixed } from '../content/plates'
import { ENTRIES, setPatches } from '../content/structures'
import { type Area, LESSONS } from '../content/lessons'
import { setLessons } from '../content/words'
import { type Change, changesOf, type Content, LISTED, MAPPED, put, rowsOf, type Saved, stack } from './changes'
import { blank, db, type DB, freshDays, setDb, through } from './db'
import { loadBody, topics } from './body'
import type { ScanLabel } from '../engine/scan'
import type { AuthorDoor, AuthorRow, Draft, MediaRow, Past, Saved as Kept } from './author'
import { type CaseDoor, type Room, setCases } from './cases'
import { AI, type Clash, seals, setClash } from './checked'
import { setClock } from './clock'
import type { ExamDoor, Item, Shelf, Sitting, Stats } from './exams'
import { ApiError, DOWN, OFFLINE } from './fault'
import type { FilmMeta } from './film'
import { addDays, iso, type PlanTask } from './plan'
import { labelTitle, scanInfo } from './scans'
import type { Audit, Fault, Report, ReviewItem, Role, User } from './shapes'

/** Somebody looking around without an account. Their work stays in this browser until they make one. */
export const [guest, setGuest] = createSignal(false)
/** Only invited people may come in, so there is no looking around either. */
export const [closed, setClosed] = createSignal(false)
const GUEST = 'strata.guest', LATER = 'strata.unsent', VISITS = 'strata.cases'
let who = '', rev = 0, seen = 0, fresh = 0
const keep = (k: string, v: unknown) => { try { if (v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode: memory only */ } }
const kept = <T>(k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null } catch { return null } }

async function call<T>(path: string, body?: unknown, leaving = false): Promise<T | undefined> {
  let r: Response
  try { r = await fetch(`/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'x-strata': '1', ...(who ? { 'x-strata-user': who } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body), keepalive: leaving, signal: AbortSignal.timeout(20_000) }) } catch { throw new ApiError(OFFLINE, 'offline') }
  if (r.status === 204) return
  const j = (await r.json().catch(() => null)) as (T & { code?: string; message?: string; field?: string }) | null
  if (r.ok) return j ?? undefined
  if (j?.code === 'auth') forget()
  throw new ApiError(j?.message ?? DOWN, j?.code === 'auth' || j?.code === 'conflict' || j?.code === 'offline' ? j.code : j && r.status < 500 ? 'invalid' : 'server', j?.field ?? undefined)
}
const soft = (e: unknown) => e instanceof ApiError && (e.code === 'offline' || e.code === 'server')

// One request at a time, in the order things were done.
let line: Promise<unknown> = Promise.resolve()
const turn = <T>(f: () => Promise<T>) => { const p = line.then(f, f); line = p.catch(() => {}); return p }
type Answer = { rev: number; vers?: Record<string, number>; aside?: Record<string, Clash> }
/** Drafts of ours that were saved: the version they were written on, and the one they made. */
const moved = new Map<string, number>()
/** The key lets a lost answer be asked for again without saving twice. */
async function send(list: Change[], key = crypto.randomUUID() as string) {
  // a draft written while an earlier one was still on its way continues from that one
  const changes = list.map((c) => { if (c.t !== 'draft') return c; let b = (c.v as { base?: number }).base; while (b !== undefined && moved.has(`${c.id}:${b}`)) b = moved.get(`${c.id}:${b}`); return { ...c, v: { ...(c.v as object), base: b } } })
  const go = () => call<Answer>('/changes', { key, changes }); let a: Answer | undefined
  try { a = await go() } catch (e) { if (!soft(e)) throw e; await new Promise((r) => setTimeout(r, 500)); a = await go() }
  if (a?.rev === rev + 1) rev = a.rev // a bigger step means another device saved too, and the next read fetches that
  for (const [id, v] of Object.entries(a?.vers ?? {})) if (!a?.aside?.[id]) { const b = (changes.find((c) => c.t === 'draft' && c.id === id)?.v as { base?: number } | undefined)?.base; if (b !== undefined && b !== v) moved.set(`${id}:${b}`, v) }
  return a
}
/** After the screen has its changes: the versions they became, and the drafts that were set aside. */
function settle(a: Answer | undefined) {
  if (!a?.vers) return
  setDb('reviews', (r) => a.vers![r.id] !== undefined && !a.aside?.[r.id], produce((r) => { r.ver = a.vers![r.id]! }))
  if (a.aside) setClash((c) => ({ ...c, ...a.aside }))
}
/** Lists that screens hold on to are updated in place. */
const KEYED = ['classes', 'notices', 'reviews', 'users', 'audit'] as const
const keyed = (d: Partial<DB>) => { for (const t of KEYED) if (d[t]) setDb(t as 'notices', reconcile(d[t] as DB['notices'], { key: 'id' })) }
const apply = (c: { send: Change[]; here: Partial<DB> }) => { const rest = Object.fromEntries(Object.entries(c.here).filter(([k]) => !(KEYED as readonly string[]).includes(k))); batch(() => { setDb(produce((d) => { put(d, c.send); Object.assign(d, rest) })); keyed(c.here) }); if (guest()) keep(GUEST, unwrap(db)) }
const diff = (f: (d: DB) => void) => changesOf(unwrap(db), f)

// Small things nobody waits for (last visited, the conversation) go out in the background and survive a refresh.
const later = new Map<string, Change>(); let laterKey = '', timer = 0
const store = () => keep(LATER, later.size ? { who, key: laterKey, changes: [...later.values()] } : undefined)
function drain() {
  clearTimeout(timer); if (!later.size || guest() || !who) return
  void turn(async () => {
    const l = [...later.values()], k = laterKey; if (!l.length) return
    try { settle(await send(l, k)); for (const c of l) if (later.get(`${c.t}:${c.id}`) === c) later.delete(`${c.t}:${c.id}`) } catch (e) { if (soft(e)) { timer = window.setTimeout(drain, 15_000); return } later.clear() }
    store()
  })
}
if (!__PREVIEW__) {
  through((f) => { const c = diff(f); apply(c); if (guest() || !who || !c.send.length) return; stack(later, c.send); laterKey = crypto.randomUUID(); store(); clearTimeout(timer); timer = window.setTimeout(drain, 700) })
  addEventListener('online', drain)
  addEventListener('pagehide', () => { if (later.size && who) void call('/changes', { key: laterKey, changes: [...later.values()] }, true).catch(() => {}) })
}

/** What reviewers published and administrators hid, for everybody including visitors. */
function show(c: Content | null | undefined) { if (!c) return; seen = c.rev; setDb('hidden', c.hidden); setFixed(c.pins); setPatches(c.text); setLessons(c.lessons); seals(c.checked, c.changed, c.cites); setCases(c.cases) }
function fill(s: Saved) {
  who = s.id; rev = s.rev; fresh = performance.now(); keyed({ classes: s.classes, notices: s.notices }); show(s.content); setDb('invites', reconcile(s.invites, { key: 'id' }))
  setDb('me', reconcile(s.me)); setDb('study', reconcile(s.study)); setDb('prefs', reconcile(s.prefs))
  for (const t of LISTED) setDb(t as 'cards', reconcile(rowsOf(s, t) as never, { key: t === 'recent' ? 'href' : 'id' }))
  for (const t of MAPPED) setDb(t as 'cases', reconcile((s.own[t] ?? {}) as never))
  setDb(produce((d) => { d.role = s.role; d.plan.tier = s.plan === 'Free' ? 'Free' : 'Pro'; d.onboarded = s.onboarded; d.signedIn = true; put(d, [...later.values()]) }))
  if (db.onboarded && db.study.days[0]?.date !== iso(new Date())) through.run((d) => { d.study.days = freshDays(d) })
}
/** Cases somebody opened without an account. This browser keeps only the random keys; the work itself is on the server and moves into the account. */
type Visits = Record<string, { key: string; done: boolean }>
const visits = () => kept<Visits>(VISITS) ?? {}
function claim(v: Visits) { const ids = Object.values(v).map((x) => x.key); if (!ids.length) return; keep(VISITS, v); void turn(() => call('/attempts/claim', { ids })).then(() => { keep(VISITS, undefined); return pull() }).catch(() => {}) }
function forget() { who = ''; rev = 0; later.clear(); store(); keep(GUEST, undefined); keep(VISITS, undefined); setGuest(false); setDb(reconcile({ ...blank(), hidden: [...db.hidden] })); try { sessionStorage.clear() } catch { /* nothing kept */ } }
/** Work done while looking around moves into the account. */
async function enter(s: Saved, first = false) {
  const mine = guest() ? unwrap(db) : undefined, list = mine && changesOf(blank(), (d) => { for (const t of ['cards', 'sessions', 'notes', 'views', 'physio'] as const) Object.assign(d, { [t]: mine[t] }); if (first) Object.assign(d.study, { mastery: mine.study.mastery, active: mine.study.active }) }).send
  const v = visits(); forget(); fill(s); claim(v)
  if (list?.length) { stack(later, list); laterKey = crypto.randomUUID(); store(); setDb(produce((d) => put(d, list))); drain() }
}

/** Called once before the first screen. False when the server could not be reached. */
export async function boot(): Promise<boolean> {
  try {
    const sent = Date.now(), { user: s, content, now, closed: shut } = (await call<{ user: Saved | null; content?: Content; now: number; closed?: boolean }>('/session'))!; setClock(now, sent); setClosed(!!shut); show(content)
    if (s) { const l = kept<{ who: string; key: string; changes: Change[] }>(LATER); if (l?.who === s.id) { stack(later, l.changes); laterKey = l.key } fill(s); drain(); claim(visits()) } else if (!shut) { const g = kept<DB>(GUEST); if (g?.v === db.v) { setGuest(true); setDb(reconcile({ ...g, hidden: [...db.hidden], study: { ...g.study, days: freshDays(g) } })) } }
    return true
  } catch { return false }
}

/** Lists that can change on another device are checked before they are shown. Everything else ships with the app. */
const OWN = new Set(['today', 'plan', 'cards', 'queue', 'practice', 'mistakes', 'results', 'joined', 'classes', 'class', 'assignment'])
const STAFF: Record<string, (id?: string) => Promise<unknown>> = {
  reviews: () => queue(), review: (id) => queue(id), content: () => pull(), audit: () => list<Audit>('audit', '/admin/log'), payments: async () => {},
  users: () => Promise.all([list<User>('users', '/admin/people'), list<Audit>('audit', '/admin/log')]), admin: () => Promise.all([list<User>('users', '/admin/people'), list<Audit>('audit', '/admin/log'), queue()]),
}
const PLACE: Record<Area, ReviewItem['region']> = { 'Nerve and muscle': 'upper-limb', 'Heart and vessels': 'thorax', Breathing: 'thorax', 'Kidney and acids': 'abdomen', Senses: 'head', Hormones: 'abdomen' }
const made = (id: string) => (AI.items[id] ? `Text written by AI, reviewed by ${AI.name}, not by a radiologist` : 'Text written by AI, not checked yet')
const list = <T,>(t: 'users' | 'audit', path: string) => turn(async () => { const l = await call<T[]>(path); if (l) keyed({ [t]: l }) })
/** Everything there is to check: the library as it ships, with what reviewers have done so far on top. A scan outline joins when somebody opens it. */
async function queue(id?: string) {
  const [plates] = await Promise.all([raw(), loadBody()]), at = Date.UTC(2026, 11, 28)
  const item = (type: ReviewItem['type'], to: string, title: string, region: ReviewItem['region'], was: string, label?: number): ReviewItem => ({ id: `${type}-${to}${label === undefined ? '' : `-${label}`}`, type, ref: to, title, region, by: 'Strata', at, status: 'waiting', priority: 'normal', ver: 0, comments: [], history: [{ by: 'Strata', at, text: was }], ...(label === undefined ? {} : { label }) })
  const all = [...plates.map((p) => item('plate', p.id, p.title, p.region, p.pins.length ? 'Landmarks placed by AI, not checked yet' : 'Plate without landmarks')), ...ENTRIES.map((e) => item('text', e.id, e.title, e.parts.map((p) => topics.get(p)?.reg).find(Boolean) ?? 'thorax', made(`text-${e.id}`))), ...LESSONS.map((l) => item('lesson', l.id, l.title, PLACE[l.area], made(`lesson-${l.id}`)))], outline = 'Outline from the source study, not checked yet'
  const m = /^labels-(.+)-(\d+)$/.exec(id ?? ''), scan = m && scanInfo(m[1]!)
  if (scan) { const r = await fetch(`/data/scans/${scan.id}/scan.json`); if (!r.ok) throw new ApiError(DOWN, 'server'); const l = ((await r.json()) as { labels: { l: number; n: string }[] }).labels.find((x) => x.l === +m[2]!); if (l) all.push(item('labels', scan.id, `${labelTitle(l.n)}, ${scan.title}`, scan.region, outline, l.l)) }
  await turn(async () => {
    const got = new Map(((await call<ReviewItem[]>('/reviews')) ?? []).map((r) => [r.id, r]))
    for (const r of got.values()) if (r.type === 'labels' && !all.some((x) => x.id === r.id)) all.push(item('labels', r.ref, r.title, r.region, outline, r.label))
    keyed({ reviews: all.map((r) => { const g = got.get(r.id); return g ? { ...r, ...g, title: r.title, region: r.region, history: [...r.history, ...g.history] } : r }) }); setDb(produce((d) => put(d, [...later.values()].filter((c) => c.t === 'draft'))))
  })
}
/** A decision, a hidden scan or a corrected item changes what everybody sees, this browser included. */
const publishes = (l: Change[]) => l.some((c) => c.t === 'decide' || c.t === 'hide' || (c.t === 'draft' && db.reviews.find((r) => r.id === c.id)?.status === 'published'))
let flying = 0, missed = false
/** An answer asked for before a change went out must not put the old state back on screen, so it is asked for again afterwards. */
const pull = (): Promise<void> => turn(async () => { if (!who) return; const s = await call<Saved>(`/state?rev=${rev}&content=${seen}`); if (!s) fresh = performance.now(); else if (flying) missed = true; else fill(s) })
/** Two screens that ask at the same moment share one answer. */
let asked: Promise<void> | undefined
const refresh = () => (guest() || !who || performance.now() - fresh < 3000 ? Promise.resolve() : (asked ??= pull().finally(() => { asked = undefined })))
if (!__PREVIEW__) document.addEventListener('visibilitychange', () => { if (!document.hidden && who && performance.now() - fresh > 30_000) void refresh().catch(() => {}) })

async function bytes(path: string) { const r = await fetch(`/api${path}`).catch(() => { throw new ApiError(OFFLINE, 'offline') }); if (!r.ok || !r.body) throw new ApiError(DOWN, 'server'); return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) }
/** What was done anyway is ticked off in today's plan. */
const tickOff = (s: DB, f: (t: PlanTask) => boolean) => { const t = s.study.days.find((d) => d.date === iso(new Date()))?.tasks.find((t) => !t.done && f(t)); if (t) t.done = true }
/** The server marks a case and writes the result. A visitor's result stays in this browser until there is an account. */
const door: CaseDoor = {
  async start(id, o = {}) { const v = visits()[id], r = (await call<Room>(`/cases/${encodeURIComponent(id)}/start`, { ...o, ...(guest() && v && !v.done && !o.again ? { resume: v.key } : {}) }))!; if (guest()) keep(VISITS, { ...visits(), [id]: { key: r.attempt, done: r.stage === 'done' } }); return r },
  look: async (r, a) => (await call<Room>(`/attempts/${r.attempt}/look`, a))!,
  async decide(r, a) {
    const x = (await call<Room>(`/attempts/${r.attempt}/decide`, a))!, d = x.done!, today = iso(new Date())
    if (guest()) keep(VISITS, { ...visits(), [r.id]: { key: r.attempt, done: true } })
    if (x.n) through.run((s) => { if (!s.study.active.includes(today)) s.study.active.unshift(today); tickOff(s, (t) => t.href === `/cases/${r.id}`); if (guest() && x.counts) { s.cases[r.id] = { at: Date.now(), score: d.score.total }; s.cards = [...s.cards.filter((c) => !d.cards.some((k) => k.id === c.id)), ...d.cards] } })
    if (!guest() && x.counts) void pull().catch(() => {}); return x
  },
  outlines: (r, study) => bytes(`/attempts/${r.attempt}/labels/${study}`), about: async (media) => (await call<FilmMeta>(`/media/${encodeURIComponent(media)}/about`))!,
}
/** The server chooses the questions, keeps the time and marks. When an exam is over, its cards and class results are there already. */
const sit = (id: string) => `/exams/${encodeURIComponent(id)}`
const exams: ExamDoor = {
  list: async () => (await call<Shelf>('/exams'))!, start: async (a) => (await call<Sitting>('/exams', a))!, read: async (id) => (await call<Sitting>(sit(id)))!, answer: async (id, a) => (await call<Item>(`${sit(id)}/answer`, a))!, stats: async () => (await call<Stats>('/exams/stats'))!,
  async finish(id) { const x = (await call<Sitting>(`${sit(id)}/finish`, {}))!, today = iso(new Date()); through.run((s) => { if (!s.study.active.includes(today)) s.study.active.unshift(today); tickOff(s, (t) => t.kind === 'exam' && t.href.split(/[?&]/).includes(`mode=${x.mode}`)) }); void pull().catch(() => {}); return x },
  async drop(id) { await call(`${sit(id)}/drop`, {}) },
}
/** Writing cases. Saving is not queued with a learner's own records, because a working copy belongs to all reviewers and has its own order. */
const desk = (id: string) => `/author/cases/${encodeURIComponent(id)}`, film = (id: string) => `/author/media/${encodeURIComponent(id)}`
const author: AuthorDoor = {
  list: async () => (await call<AuthorRow[]>('/author/cases')) ?? [], create: async (title) => (await call<{ id: string }>('/author/cases', { title }))!.id, read: async (id) => (await call<Draft>(desk(id)))!, versions: async (id) => (await call<Past[]>(`${desk(id)}/versions`)) ?? [],
  save: async (id, base, doc, o = {}) => (await call<Kept>(desk(id), { base, doc, over: !!o.over }, o.leaving && JSON.stringify(doc).length < 60_000))!, async step(id, from, to, base, text = '') { await call(`${desk(id)}/step`, { from, to, base, text }); if (from === 'published' || to === 'published') await pull().catch(() => {}) }, async say(id, text) { await call(`${desk(id)}/say`, { text }) },
  media: async () => (await call<MediaRow[]>('/author/media')) ?? [], one: async (id) => (await call<MediaRow>(film(id)))!, async drop(id) { await call(`${film(id)}/remove`, {}) }, async change(id, c) { await call(film(id), c) },
  async scan(id) { if (!id.startsWith('case-')) return; const u = `/author/scans/${encodeURIComponent(id)}`, [names, lab] = await Promise.all([call<ScanLabel[]>(`${u}/names`), bytes(`${u}/outlines`)]); return { names: names ?? [], lab } },
  async upload(name, files, on) {
    const { id } = (await call<{ id: string }>('/author/media', { name }))!, all = files.reduce((n, f) => n + f.size, 0) || 1; let sent = 0, k = 0
    const one = async (n: number) => {
      for (let i = 0; ; i++) {
        const r = await fetch(`/api${film(id)}/file?n=${n}`, { method: 'POST', headers: { 'x-strata': '1', 'x-strata-user': who, 'content-type': 'application/octet-stream' }, body: files[n] }).catch(() => undefined); if (r?.ok) break
        if (r && r.status < 500) throw new ApiError(((await r.json().catch(() => null)) as { message?: string } | null)?.message ?? (r.status === 413 ? 'One of the files is too large. Strata takes up to 96 MB a file.' : DOWN), 'invalid'); if (i === 3) throw new ApiError(OFFLINE, 'offline'); await new Promise((f) => setTimeout(f, 800 * 2 ** i))
      }
      sent += files[n]!.size; on(sent / all)
    }
    const lane = async () => { while (k < files.length) await one(k++) }; await Promise.all(Array.from({ length: Math.min(4, files.length) }, lane)); await call(`${film(id)}/finish`, {}); return id
  },
}
export type Version = { id: string; ver: number; by: string; at: number; aside: boolean; work: Pick<ReviewItem, 'pins' | 'text' | 'checks' | 'cites'> }
export const live = {
  /** `id` names one item, for lists that do not hold everything. */
  async read<T>(label: string, pick: (d: DB) => T, _empty?: T, id?: string): Promise<T> { if (STAFF[label]) await STAFF[label](id); else if (OWN.has(label)) await refresh(); return pick(db) },
  async optimistic(_label: string, f: (d: DB) => void, undo: (d: DB) => void) { const c = diff(f); apply(c); if (guest() || !c.send.length) return; flying++; try { settle(await turn(() => send(c.send))); if (publishes(c.send)) missed = true } catch (e) { if (who) apply(diff(undo)); throw e } finally { if (!--flying && missed) { missed = false; void pull().catch(() => {}) } } },
  async commit(_label: string, f: (d: DB) => void) { await turn(async () => { const c = diff(f), a = !guest() && c.send.length ? await send(c.send) : undefined; const out = publishes(c.send); apply(c); settle(a); if (out) void pull().catch(() => {}) }) },
  /** Actions with nothing to store. The tutor still answers from the app itself; the rest waits for its journey. */
  async ping(label: string) { if (label !== 'tutor') throw new ApiError('This part of Strata is not connected yet.', 'invalid') },
  /** Joining is the learner's own step. Reminders reach people who joined, inside Strata, once an hour. */
  classes: {
    async join(code: string) { await turn(() => call('/classes/join', { code })); await pull() },
    async accept(id: string) { await turn(() => call('/classes/accept', { id })); await pull() },
    async leave(id: string) { await turn(() => call('/classes/leave', { id })); await pull() },
    async nudge(id: string, students: string[], task?: string) { return (await turn(() => call<{ sent: number }>('/classes/nudge', { class: id, students, task })))!.sent },
  },
  cases: door, author, exams,
  /** Earlier work on an item, and drafts that were set aside. */
  async versions(id: string) { return (await turn(() => call<Version[]>(`/reviews/versions?id=${encodeURIComponent(id)}`))) ?? [] },
  /** Who is signed in, so that a list can tell which row is theirs. */
  id: () => who,
  people: {
    /** Answers with a link to hand over, because Strata cannot send email yet. */
    async invite(p: { name: string; email: string; role: Role }) { const { link } = (await turn(() => call<{ link: string }>('/admin/invite', { name: p.name, mail: p.email, role: p.role })))!; await STAFF.users!().catch(() => {}); return link },
    async again(u: { id: string; name: string }) { return (await turn(() => call<{ link: string }>('/admin/invite-again', { id: u.id })))!.link },
  },
  /** Mistakes people find, and questions. Nobody needs an account to write. */
  reports: {
    async send(r: { about: string; title: string; href: string; text: string; mail?: string }) { await call('/reports', r) },
    list: async () => (await call<Report[]>('/reports')) ?? [],
    async close(id: string, answer: string) { await call(`/reports/${id}/close`, { answer }) },
  },
  faults: async () => (await call<Fault[]>('/admin/faults')) ?? [],
  account: {
    async signUp(p: { name: string; mail: string; pass: string; code?: string }) { await enter((await call<Saved>('/auth/sign-up', p))!, true) },
    async signIn(p: { mail: string; pass: string }) { await enter((await call<Saved>('/auth/sign-in', p))!) },
    async signOut() { if (guest()) { forget(); return } if (later.size) { drain(); await line } await call('/auth/sign-out', {}); forget() },
    async forgot(mail: string) { await call('/auth/forgot', { mail }) },
    async reset(token: string, pass: string) { await enter((await call<Saved>('/auth/reset', { token, pass }))!) },
    async password(old: string, now: string) { await call('/auth/password', { old, now }) },
    async email(mail: string, pass: string) { await turn(() => call('/auth/email', { mail, pass })); setDb('me', 'email', mail); rev = -1 },
    async remove() { await call('/auth/delete', { confirm: 'delete' }); forget() },
    guest() { setGuest(true); setDb(produce((d) => { d.signedIn = d.onboarded = true; d.study.exam = iso(addDays(new Date(), 60)); d.study.days = freshDays(d) })); keep(GUEST, unwrap(db)) },
  },
}
