/** The one store every screen reads. Preview builds fill it with synthetic records; the real app fills it from the server. */
import { createStore, produce, reconcile, unwrap } from 'solid-js/store'
import type { Region } from './body'
import { iso } from './plan'
import { seed } from './seed'
import { type DB, planFor, REGION_IDS as R, type Role } from './shapes'
export * from './shapes'

const STAFF: Partial<Record<Role, DB['me']>> = { reviewer: { name: 'Dr Selin Aksoy', email: 'selin.aksoy@example.edu', stage: 'Teacher', goal: '', avatar: 'var(--c3)' }, educator: { name: 'Marcus Oyelaran', email: 'marcus.oyelaran@example.edu', stage: 'Teacher', goal: '', avatar: 'var(--c1)' }, admin: { name: 'Layla Osman', email: 'layla.osman@example.edu', stage: 'Curious person', goal: '', avatar: 'var(--c5)' } }
/** Each role is its own person: names, avatars and log entries change with it, and edits to a profile stay. */
export function beRole(d: DB, r: Role) { if (r === d.role) return; d.others[d.role] = { ...d.me }; d.me = { ...(d.others[r] ?? STAFF[r] ?? d.me) }; d.role = r }
/** What the bell shows for the person signed in. */
export const myNotices = (d: DB = db) => d.notices.filter((n) => (n.to ?? 'learner') === d.role)

/** A new account starts with nothing of its own. The class is there because its teacher invited this address. */
export function newLearner(d: DB, name: string, email: string) {
  beRole(d, 'learner'); Object.assign(d.me, { name, email })
  const none = () => Object.fromEntries(R.map((k) => [k, 0])) as Record<Region, number>
  Object.assign(d.study, { mastery: none(), streak: 0, active: [], days: [] })
  Object.assign(d, { cards: [], sessions: [], recent: [], notes: [], views: [], uploads: [], chat: [], physio: {}, cases: {}, offline: {} })
  d.plan = { tier: 'Free', cycle: 'year', renews: null, card: null, cancelled: false, invoices: [] }
  d.notices = d.notices.filter((n) => n.to || n.id === 'no2')
  for (const c of d.classes) { const s = c.students.find((x) => x.id === 'me'); if (s) { Object.assign(s, { name, email, mastery: none(), last: Date.now(), streak: 0 }); for (const a of c.assignments) a.results.me = undefined } }
}

const KEY = 'strata.preview'
const load = (): DB => { try { const d = JSON.parse(localStorage.getItem(KEY) || 'null') as DB | null; if (d?.v === 6) { d.study.days = freshDays(d); for (const u of d.uploads) if (u.status !== 'ready' && u.status !== 'failed') { u.status = 'failed'; u.error = 'The upload stopped when the page closed.' } return d } } catch { /* fall through to a clean seed */ } return seed() }
/** A plan made yesterday still has to start today; ticks on days we keep are preserved. */
export function freshDays(d: DB) { const t = iso(new Date()); if (d.study.days[0]?.date === t) return d.study.days; const old = new Map(d.study.days.map((x) => [x.date, x])); return planFor(d.study, d.cards).map((x) => old.get(x.date) ?? x) }

/** Nobody signed in, nothing stored. */
export const blank = (): DB => ({
  v: 6, signedIn: false, onboarded: false, role: 'learner', me: { name: 'Guest', email: '', stage: '', goal: '', avatar: 'var(--c2)' }, others: {}, plan: { tier: 'Free', cycle: 'year', renews: null, card: null, cancelled: false, invoices: [] },
  study: { exam: '', minutes: 30, rest: [0], focus: ['upper-limb', 'thorax', 'abdomen'], mastery: Object.fromEntries(R.map((k) => [k, 0])) as Record<Region, number>, days: [], streak: 0, active: [] },
  cards: [], sessions: [], recent: [], notes: [], views: [], uploads: [], notices: [], chat: [], physio: {}, cases: {}, offline: {}, prefs: { reminders: true, reminderAt: '18:30', weekly: true, product: false }, reviews: [], classes: [], users: [], audit: [], payments: [], hidden: [], tipsSeen: [],
})
export const [db, setDb] = createStore<DB>(__PREVIEW__ ? load() : blank())
let t = 0
export const flush = () => { clearTimeout(t); t = 0; try { localStorage.setItem(KEY, JSON.stringify(unwrap(db))) } catch { /* private mode: keep working in memory */ } }
export const persist = () => { clearTimeout(t); t = window.setTimeout(flush, 120) }
// a refresh or a closed tab must not drop the change made just before it
globalThis.addEventListener?.('pagehide', () => { if (t) flush() })
type Write = (f: (d: DB) => void) => void
/** The server connection takes over writing by handing its own way of doing it to `through`. */
export const through = Object.assign((f: Write) => { through.run = f }, { run: ((f) => { setDb(produce(f)); persist() }) as Write })
/** A change nobody waits for. */
export const write: Write = (f) => through.run(f)
export const resetDb = (keep?: { signedIn: boolean; role: Role }) => { const s = seed(); if (keep) { s.signedIn = s.onboarded = keep.signedIn; beRole(s, keep.role) } setDb(reconcile(s)); try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* memory only */ } }
let uid = Date.now()
/** The end is random, because two people can add something in the same millisecond. */
export const newId = (p = 'x') => `${p}${(uid++).toString(36)}${Math.random().toString(36).slice(2, 8)}`
