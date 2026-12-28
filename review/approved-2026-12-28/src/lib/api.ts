/**
 * The only door between screens and data. The prototype answers from `db.ts` in this browser.
 * A real backend replaces the bodies of these functions; the screens stay as they are.
 */
import { createEffect, createSignal, on, onCleanup, untrack } from 'solid-js'
import { createStore } from 'solid-js/store'
import { db, write, type DB } from './db'

export type Net = 'normal' | 'slow' | 'offline' | 'flaky'
/** Review-only switches. In a production build nothing can change them. */
export const [scenario, setScenario] = createStore<{ net: Net; empty: boolean; failNext: string; version: number }>({ net: 'normal', empty: false, failNext: '', version: 0 })

export class ApiError extends Error { constructor(message: string, public code: 'offline' | 'server' | 'declined' | 'invalid' | 'conflict' = 'server') { super(message) } }
let flip = 0
/** Simulated round trip: short in normal use, long or failing when a reviewer asks for it. */
async function trip(kind: 'read' | 'write', label: string) {
  const net = scenario.net, ms = net === 'slow' ? 2200 : kind === 'read' ? 60 : 260
  await new Promise((r) => setTimeout(r, ms))
  if (net === 'offline') throw new ApiError('You are offline. Nothing was lost; try again when you are back.', 'offline')
  if (scenario.failNext === label || (scenario.failNext === '*' && kind === 'write')) { setScenario('failNext', ''); throw new ApiError('The server did not answer. Your changes are still here.', 'server') }
  if (net === 'flaky' && ++flip % 2) throw new ApiError('The server did not answer. Your changes are still here.', 'server')
}
export const api = {
  /** Read a slice of the store after a simulated trip. The value stays live, so later writes show up. */
  async read<T>(label: string, pick: (d: DB) => T, whenEmpty?: T): Promise<T> { await trip('read', label); return scenario.empty && whenEmpty !== undefined ? whenEmpty : pick(db) },
  /** Write now, confirm with the server, roll back if it refuses. */
  async optimistic(label: string, apply: (d: DB) => void, undo: (d: DB) => void) { write(apply); try { await trip('write', label) } catch (e) { write(undo); throw e } },
  /** Write only after the server accepts. */
  async commit(label: string, apply: (d: DB) => void) { await trip('write', label); write(apply) },
  async ping(label: string) { await trip('write', label) },
}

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
