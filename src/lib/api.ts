/**
 * The only door between screens and data. Preview builds answer from synthetic records in this browser;
 * every other build talks to the Strata server through `live.ts`. The choice is made at build time.
 */
import { createEffect, createSignal, on, onCleanup, untrack } from 'solid-js'
import { createStore } from 'solid-js/store'
import { db, type DB, newId, newLearner, resetDb, write } from './db'
import { ApiError, DOWN, OFFLINE } from './fault'
import { setCases } from './cases'
import { guest as looking, live } from './live'
import { mockCases, rows } from './mockcases'
export { ApiError } from './fault'

export type Net = 'normal' | 'slow' | 'offline' | 'flaky'
/** Review-only switches. In a production build nothing can change them. */
export const [scenario, setScenario] = createStore<{ net: Net; empty: boolean; failNext: string; version: number }>({ net: 'normal', empty: false, failNext: '', version: 0 })

let flip = 0
/** Simulated round trip: short in normal use, long or failing when a reviewer asks for it. */
async function trip(kind: 'read' | 'write', label: string) {
  const net = scenario.net, ms = net === 'slow' ? 2200 : kind === 'read' ? 60 : 260
  await new Promise((r) => setTimeout(r, ms))
  if (net === 'offline') throw new ApiError(OFFLINE, 'offline')
  if (scenario.failNext === label || (scenario.failNext === '*' && kind === 'write')) { setScenario('failNext', ''); throw new ApiError(DOWN, 'server') }
  if (net === 'flaky' && ++flip % 2) throw new ApiError(DOWN, 'server')
}
const mock: typeof live = {
  /** Read a slice of the store after a simulated trip. The value stays live, so later writes show up. */
  async read<T>(label: string, pick: (d: DB) => T, whenEmpty?: T): Promise<T> { await trip('read', label); return scenario.empty && whenEmpty !== undefined ? whenEmpty : pick(db) },
  /** Write now, confirm with the server, roll back if it refuses. */
  async optimistic(label, apply, undo) { write(apply); try { await trip('write', label) } catch (e) { write(undo); throw e } },
  /** Write only after the server accepts. */
  async commit(label, apply) { await trip('write', label); write(apply) },
  async ping(label) { await trip('write', label) },
  classes: {
    async join(code) { await trip('write', 'join'); const c = code.toUpperCase().replace(/[^A-Z0-9]/g, ''), k = db.classes.find((x) => x.code.replace('-', '') === c); if (!k) throw new ApiError('No class has this code. Check it with your teacher.', 'invalid', 'code'); write((d) => { const x = d.classes.find((y) => y.id === k.id)!; if (!x.students.some((s) => s.id === 'me')) x.students.push({ id: 'me', name: d.me.name, email: d.me.email, mastery: { ...d.study.mastery }, last: Date.now(), streak: d.study.streak }) }) },
    async accept(id) { await trip('write', 'join'); write((d) => { d.invites = d.invites?.filter((x) => x.id !== id) }) },
    async leave(id) { await trip('write', 'join'); write((d) => { d.invites = d.invites?.filter((x) => x.id !== id); const k = d.classes.find((x) => x.id === id); if (k) k.students = k.students.filter((s) => s.id !== 'me') }) },
    async nudge(_id, students) { await trip('write', 'nudge'); return students.length },
  },
  cases: /* @__PURE__ */ mockCases(trip),
  /** Writing cases needs the real server, so the preview does not offer it. */
  author: new Proxy({} as (typeof live)['author'], { get: () => async () => { throw new ApiError('Writing cases needs the real server.', 'invalid') } }),
  exams: new Proxy({} as (typeof live)['exams'], { get: () => async () => { throw new ApiError('Practice exams need the real server.', 'invalid') } }),
  async versions() { return [] },
  id: () => 'u40',
  people: {
    async invite(p) { await trip('write', 'invite'); write((d) => { d.users.unshift({ id: newId('u'), ...p, plan: 'Free', status: 'invited', joined: Date.now(), last: Date.now(), country: 'Not set' }); d.audit.unshift({ id: newId('au'), at: Date.now(), who: d.me.name, action: 'Invited person', target: p.name }) }); return '' },
    async again(u) { await trip('write', 'user'); write((d) => { d.audit.unshift({ id: newId('au'), at: Date.now(), who: d.me.name, action: 'Sent invitation again', target: u.name }) }); return '' },
  },
  /** Offered only where there is a server to send to. */
  reports: { async send() { await trip('write', 'report') }, list: async () => [], async close() { await trip('write', 'report') } },
  faults: async () => [],
  account: {
    async signUp(p) { await trip('write', 'signin'); write((d) => { d.signedIn = true; d.onboarded = false; newLearner(d, p.name, p.mail) }) },
    async signIn(p) { await trip('write', 'signin'); if (/^wrong/i.test(p.pass)) throw new ApiError('That email and password do not match.', 'invalid'); write((d) => { d.signedIn = d.onboarded = true }) },
    async signOut() { write((d) => { d.signedIn = false }) },
    async forgot() { await trip('write', 'reset') },
    async reset() { await trip('write', 'reset'); write((d) => { d.signedIn = d.onboarded = true }) },
    async password() { await trip('write', 'password') },
    async email(mail) { await trip('write', 'profile'); write((d) => { d.me.email = mail }) },
    async remove() { await trip('write', 'delete'); resetDb() },
    guest() { write((d) => { d.signedIn = d.onboarded = true; d.role = 'learner' }) },
  },
}
export const api = __PREVIEW__ ? mock : live
if (__PREVIEW__) setCases(rows())
/** True for somebody without an account. The preview has no such person. */
export const guest = () => !__PREVIEW__ && looking()

export type Query<T> = { data: () => T | undefined; error: () => Error | undefined; loading: () => boolean; retry: () => void }
/** Loads when its inputs or the active scenario change; keeps old data on screen while refreshing. */
export function useQuery<T>(f: () => Promise<T>, dep: () => unknown = () => 0): Query<T> {
  const [data, setData] = createSignal<T>(), [error, setError] = createSignal<Error>(), [loading, setLoading] = createSignal(true)
  let n = 0
  onCleanup(() => { n = -1 })
  const go = async () => { const k = ++n; setLoading(true); setError(undefined); try { const d = await f(); if (k === n) setData(() => d) } catch (e) { if (k === n) setError(e as Error) } finally { if (k === n) setLoading(false) } }
  createEffect(on([() => scenario.version, () => scenario.net, () => scenario.empty, dep], () => { untrack(() => void go()) }))
  return { data, error, loading, retry: () => void go() }
}
