/** Turns "what a screen did to the store" into the short list of records the server has to save, and back again. */
import { produce, setAutoFreeze } from 'immer'
import type { CaseRow } from './cases'
import type { Cite } from './checked'
import { ApiError } from './fault'
import { scanInfo } from './scans'
import type { Assignment, Audit, DB, Klass, Notice, ReviewItem, User } from './shapes'

setAutoFreeze(false)
/** `v: null` removes the record. For `me`, `study` and `prefs`, `v` holds only the fields that changed. */
export type Change = { t: string; id: string; v: unknown }
type Row = Record<string, unknown>
const newest = (a: Row, b: Row) => Number(b.at) - Number(a.at), idOf = (x: Row) => String(x.id)
const LISTS: Record<string, { id: (x: Row) => string; order: (a: Row, b: Row) => number }> = {
  cards: { id: idOf, order: (a, b) => Number(a.added) - Number(b.added) }, sessions: { id: idOf, order: newest }, notes: { id: idOf, order: newest }, views: { id: idOf, order: newest },
  recent: { id: (x) => String(x.href), order: newest }, chat: { id: idOf, order: (a, b) => Number(a.at) - Number(b.at) || (idOf(a) < idOf(b) ? -1 : 1) },
}
const MAPS = ['physio', 'cases'], PARTS = ['me', 'study', 'prefs']
/** Belongs to this device, so it is never sent. */
const HERE = ['signedIn', 'offline', 'tipsSeen']
const lost = () => new ApiError('This part of Strata is not connected yet.', 'invalid')
const plain = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T))

/** What a teacher changed in their classes, and what a learner hands in. A class that comes back brings its students and work with it. */
function taught(a: Klass[], b: Klass[], sessions: DB['sessions']): Change[] {
  const out: Change[] = [], hand: Change[] = [], was = new Map(a.map((k) => [k.id, k])), same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)
  const head = (k: Klass) => ({ name: k.name, term: k.term, code: k.code }), work = (w: Assignment) => ({ title: w.title, mode: w.mode, regions: w.regions, count: w.count, due: w.due, status: w.status, ...(['scan', 'plate', 'exam', 'case'].includes(w.mode) && w.ref ? { ref: w.ref } : {}) })
  for (const k of b) {
    const o = was.get(k.id); if (o === k) continue
    if (!o || !same(head(o), head(k))) out.push({ t: 'class', id: k.id, v: head(k) }); if (!o) continue
    const st = new Map(o.students.map((s) => [s.id, s])), wk = new Map(o.assignments.map((w) => [w.id, w])), at = (id: string) => `${k.id}/${id}`
    for (const s of k.students) { const p = st.get(s.id); if (!p) out.push({ t: 'student', id: at(s.id), v: { name: s.name, email: s.email } }); else if (!same(p, s)) throw lost() }
    for (const w of k.assignments) {
      const p = wk.get(w.id); if (p === w) continue
      if (!p || !same(work(p), work(w))) out.push({ t: 'task', id: at(w.id), v: work(w) })
      const r = w.results.me; if (p && r && !same(p.results.me, r)) { const s = sessions.find((x) => x.at === r.at); if (!s) throw lost(); hand.push({ t: 'handin', id: at(w.id), v: { session: s.id, score: r.score } }) }
    }
    for (const id of st.keys()) if (!k.students.some((s) => s.id === id)) out.push({ t: 'student', id: at(id), v: null })
    for (const id of wk.keys()) if (!k.assignments.some((w) => w.id === id)) out.push({ t: 'task', id: at(id), v: null })
  }
  for (const id of was.keys()) if (!b.some((k) => k.id === id)) out.push({ t: 'class', id, v: null })
  return [...out, ...hand]
}
const differs = (x: unknown, y: unknown) => JSON.stringify(x) !== JSON.stringify(y)
/** What the server needs to know about an item the first time somebody works on it. */
const about = (r: ReviewItem) => ({ kind: r.type, ref: r.ref, title: r.title, region: r.region, ...(r.label === undefined ? {} : { label: r.label }) })
/** A reviewer's comments, work and decisions. The decision goes last, because it is about the rest. */
function checked(a: ReviewItem[], b: ReviewItem[]): Change[] {
  const was = new Map(a.map((r) => [r.id, r]))
  return b.flatMap((r) => {
    const o = was.get(r.id), out: Change[] = []; if (o === r) return out; if (!o) throw lost()
    const it = about(r), work = Object.fromEntries((['pins', 'text', 'checks', 'cites'] as const).filter((k) => r[k] && differs(o[k], r[k])).map((k) => [k, r[k]]))
    for (const c of r.comments.slice(o.comments.length)) out.push({ t: 'comment', id: r.id, v: plain({ about: it, text: c.text, vox: c.vox, where: c.where }) })
    if (Object.keys(work).length) out.push({ t: 'draft', id: r.id, v: plain({ about: it, base: o.ver, ...work }) })
    if (o.status !== r.status) out.push({ t: 'decide', id: r.id, v: { about: it, from: o.status, to: r.status, ...(r.history.at(-1)?.text === 'Decision undone' ? { undo: true } : {}) } })
    return out
  })
}
/** An administrator changes role, plan and status. New people come in by invitation, and nobody is edited otherwise. */
function people(a: User[], b: User[]): Change[] {
  const was = new Map(a.map((u) => [u.id, u]))
  return b.flatMap((u) => { const o = was.get(u.id); if (o === u) return []; const k = (Object.keys(u) as (keyof User)[]).filter((i) => o?.[i] !== u[i]); if (!o || k.some((i) => i !== 'role' && i !== 'plan' && i !== 'status' && i !== 'radiologist')) throw lost(); return k.length ? [{ t: 'user', id: u.id, v: Object.fromEntries(k.map((i) => [i, u[i]])) }] : [] })
}
const hides = (a: string[], b: string[]): Change[] => [...new Set([...a, ...b])].filter((s) => a.includes(s) !== b.includes(s)).map((s) => ({ t: 'hide', id: s, v: { off: b.includes(s), title: scanInfo(s)?.title ?? s } }))
/** The server writes the log itself. Only a step that changes nothing else has to be reported. */
const logged = (a: Audit[], b: Audit[]): Change[] => { const was = new Set(a.map((x) => x.id)); return b.filter((x) => !was.has(x.id) && x.action === 'Exported user list').map((x) => ({ t: 'log', id: x.id, v: { action: x.action, target: x.target } })) }
const STEPS: Record<string, (a: never, b: never) => Change[]> = { notices: seen, reviews: checked, users: people, hidden: hides, audit: logged }

/** Only the server writes notices; here they can be read. */
function seen(a: Notice[], b: Notice[]): Change[] { const was = new Map(a.map((n) => [n.id, n.read])); return b.flatMap((n) => { const r = was.get(n.id); if (r === undefined) throw lost(); return n.read && !r ? [{ t: 'notice', id: n.id, v: { read: true } }] : [] }) }

/** Runs `f` on a copy of `base` and lists what came out different. The base itself is not touched. */
export function changesOf(base: DB, f: (d: DB) => void): { send: Change[]; here: Partial<DB> } {
  const a = base as unknown as Record<string, unknown>, b = produce(base, (d) => { f(d as DB) }) as unknown as Record<string, unknown>, send: Change[] = [], after: Change[] = [], here: Row = {}
  for (const t of Object.keys(b)) {
    if (a[t] === b[t]) continue
    if (HERE.includes(t)) { here[t] = plain(b[t]); continue }
    // the screens keep the new list as it is, the server gets the steps; a result goes last because it points at its session
    if (t === 'classes') { after.push(...taught(a[t] as Klass[], b[t] as Klass[], b.sessions as DB['sessions'])); here[t] = plain(b[t]); continue }
    if (STEPS[t]) { send.push(...STEPS[t](a[t] as never, b[t] as never)); here[t] = plain(b[t]); continue }
    if (t === 'onboarded') { send.push({ t, id: '', v: b[t] }); continue }
    if (PARTS.includes(t)) { const x = a[t] as Row, y = b[t] as Row, k = Object.keys(y).filter((i) => x[i] !== y[i]); if (k.length) send.push({ t, id: '', v: plain(Object.fromEntries(k.map((i) => [i, y[i]]))) }); continue }
    const l = LISTS[t], pair = (v: unknown) => new Map(l ? (v as Row[]).map((x) => [l.id(x), x as unknown]) : Object.entries(v as Row))
    if (!l && !MAPS.includes(t)) throw lost()
    const was = pair(a[t]), now = pair(b[t])
    for (const [id, v] of now) if (was.get(id) !== v) send.push({ t, id, v: plain(v) })
    for (const id of was.keys()) if (!now.has(id)) send.push({ t, id, v: null })
  }
  return { send: [...send, ...after], here: here as Partial<DB> }
}

/** Keeps the object a row is drawn from, so a list does not redraw what stayed. */
const into = (x: Row, v: Row) => { for (const k of Object.keys(x)) if (!(k in v)) delete x[k]; Object.assign(x, v) }
/** Applies changes to a store draft. Doing it twice gives the same result. */
export function put(d: DB, list: Change[]) {
  const s = d as unknown as Record<string, unknown>
  for (const c of list) {
    const v = plain(c.v) as Row | null, l = LISTS[c.t]
    if (/^(class|student|task|handin|comment|decide|hide|user|log)$/.test(c.t)) continue // the lists these change arrive whole
    if (c.t === 'draft') { const r = d.reviews.find((x) => x.id === c.id), { about: _, base: _b, ...work } = v!; if (r) Object.assign(r, work); continue }
    if (c.t === 'notice') { const n = d.notices.find((x) => x.id === c.id); if (n) n.read = true }
    else if (c.t === 'onboarded') s[c.t] = v
    else if (PARTS.includes(c.t)) Object.assign(s[c.t] as Row, v)
    else if (l) {
      const rows = s[c.t] as Row[], i = rows.findIndex((x) => l.id(x) === c.id)
      if (!v) { if (i >= 0) rows.splice(i, 1) } else if (i >= 0) into(rows[i]!, v); else { const at = rows.findIndex((x) => l.order(v, x) < 0); rows.splice(at < 0 ? rows.length : at, 0, v) }
    } else { const m = s[c.t] as Row; if (!v) delete m[c.id]; else m[c.id] = v }
  }
}
/** Later changes to the same record replace earlier ones, so a queue holds each record once. */
export function stack(queue: Map<string, Change>, list: Change[]) {
  for (const c of list) { const k = `${c.t}:${c.id}`, was = queue.get(k); queue.delete(k); queue.set(k, was && (PARTS.includes(c.t) || c.t === 'draft') ? { ...c, v: { ...(was.v as Row), ...(c.v as Row) } } : c) }
}
export type Saved = { id: string; rev: number; role: DB['role']; onboarded: boolean; me: DB['me']; study: DB['study']; prefs: DB['prefs']; own: Record<string, Record<string, Row>>; classes: Klass[]; invites: NonNullable<DB['invites']>; notices: Notice[]; plan: User['plan']; content: Content | null }
/** What reviewers and administrators changed for everybody, on top of the files that ship with the app. */
export type Content = { rev: number; pins: Record<string, { n: string; x: number; y: number }[]>; text: Record<string, Record<string, string>>; lessons: Record<string, Record<string, string>>; cites: Record<string, Record<string, Cite[]>>; /** published with other words than the app ships */ changed: string[]; /** signed by a radiologist */ checked: Record<string, { name: string; at: number }>; hidden: string[]; cases: CaseRow[] }
/** Records arrive by id; screens expect them in order. */
export const rowsOf = (s: Saved, t: string) => Object.values(s.own[t] ?? {}).sort(LISTS[t]!.order)
export const LISTED = Object.keys(LISTS), MAPPED = MAPS
