/** The one atlas view every screen shares: the atlas page, Today, practice, the tutor and voice all steer it. */
import { createEffect, createRoot, createSignal, onCleanup, onMount } from 'solid-js'
import { createStore, produce, reconcile, unwrap } from 'solid-js/store'
import { atlas, atlasExists, freshView, type AtlasView } from '../engine/atlas'
import { B, bodyReady, loadBody, topics, type Region, type Topic } from './body'
import { db, write } from './db'

export const [av, setAv] = createStore<AtlasView>(freshView())
const [past, setPast] = createSignal<AtlasView[]>([])
const [future, setFuture] = createSignal<AtlasView[]>([])
export const canUndo = () => past().length > 0, canRedo = () => future().length > 0
const snap = (): AtlasView => structuredClone(unwrap(av))
let lastKey = '', lastAt = 0
/** Change the view. Calls that share a `key` within a second collapse into one undo step (a drag is one step). */
export function change(f: (v: AtlasView) => void, key = '') {
  const now = Date.now()
  if (!key || key !== lastKey || now - lastAt > 1000) setPast((p) => [...p.slice(-39), snap()])
  lastKey = key; lastAt = now
  setFuture([]); setAv(produce(f))
}
export const quiet = (f: (v: AtlasView) => void) => setAv(produce(f))
export function undo() { const p = past().at(-1); if (!p) return; setFuture((x) => [...x, snap()]); setPast((x) => x.slice(0, -1)); setAv(reconcile(p)) }
export function redo() { const f = future().at(-1); if (!f) return; setPast((x) => [...x, snap()]); setFuture((x) => x.slice(0, -1)); setAv(reconcile(f)) }
export const setView = (v: Partial<AtlasView>, track = false) => { if (track) setPast((p) => [...p.slice(-39), snap()]); else { setPast([]); setFuture([]) } setAv(reconcile({ ...freshView(), ...v })) }

export const [progress, setProgress] = createSignal({ done: 0, total: 11, error: '' })
/** idle until a 3D screen is first opened, so scan-only visits never download the body */
export const [engine, setEngine] = createSignal<'idle' | 'loading' | 'ready' | 'failed' | 'lost'>('idle')
let started: Promise<void> | undefined
export function startAtlas() {
  return (started ??= (async () => {
    setEngine('loading'); setProgress({ done: 0, total: 11, error: '' })
    try {
      await loadBody()
      const a = atlas()
      if (a.failed) throw new Error(a.failed)
      a.onProgress = (done, total, error) => { setProgress({ done, total, error: error ?? '' }); if (done === 1) setEngine('ready') }
      a.onLost = () => setEngine('lost')
      createRoot(() => createEffect(() => { track(av); a.set(snap()) }))
      await a.load()
      setEngine('ready')
    } catch (e) { started = undefined; setProgress((p) => ({ ...p, error: (e as Error).message })); setEngine('failed') }
  })())
}
const track = (o: object) => { for (const v of Object.values(o)) if (v && typeof v === 'object') track(v) }

/** Ids for a topic: one side by default, both when asked. */
export const idsOf = (t: Topic, both = true) => (both ? t.ids : t.ids.filter((i) => B[i]!.side !== 'l'))
/** Pick one structure in the body and bring it into view. */
export function show(slugs: string[], o: { isolate?: boolean; both?: boolean; frame?: boolean; xray?: boolean; pad?: number } = {}) {
  const ids = slugs.flatMap((s) => { const t = topics.get(s); return t ? idsOf(t, o.both ?? false) : [] })
  if (!ids.length) return false
  change((v) => { v.selected = ids; v.hidden = v.hidden.filter((h) => !ids.includes(h)); if (o.isolate) v.isolate = ids; else if (v.isolate.length && !ids.some((i) => v.isolate.includes(i))) v.isolate = []; if (o.xray !== undefined) v.xray = o.xray; if (v.region !== 'all' && !ids.every((i) => B[i]!.reg === v.region)) v.region = 'all' })
  if (o.frame !== false) atlas().frame(ids, { pad: o.pad ?? 1.9 })
  return true
}
export const regionIds = (r: Region) => (bodyReady() ? B.filter((s) => s.reg === r && !s.kind && !s.variant && !['skin', 'fascia', 'lymph'].includes(s.sys)).map((s) => s.i) : [])

/** Remember what was opened, newest first, without duplicates. */
export const visited = (x: { ref: string; title: string; kind: string; href: string }) => write((d) => { d.recent = [{ ...x, at: Date.now() }, ...d.recent.filter((r) => r.href !== x.href)].slice(0, 24) })
export const noteFor = (ref: string) => db.notes.find((n) => n.ref === ref)
export const [stageHost, setStageHost] = createSignal<'off' | 'full' | 'today'>('off')

let owner = 0
/** A screen asks for the 3D stage while it is mounted; the last one to ask keeps it. */
export function useStage(mode: 'full' | 'today') {
  const me = ++owner
  onMount(() => { if (owner === me) setStageHost(mode) })
  onCleanup(() => { if (owner === me) { setStageHost('off'); if (atlasExists()) atlas().setSpin(0) } })
}
type Packed = { p: number; s: number[]; i: number[]; h: number[]; x: 0 | 1; r: string; o: string[]; c: AtlasView['section']; e: number; m: AtlasView['mode']; v: 0 | 1; k: number[] }
/** The whole view, camera included, as text that fits in a link. */
export function packView() {
  const a = atlas(), n = (x: number) => Math.round(x * 1000) / 1000
  const q: Packed = { p: n(av.peel), s: [...av.selected], i: [...av.isolate], h: [...av.hidden], x: av.xray ? 1 : 0, r: av.region, o: Object.keys(av.systems).filter((k) => av.systems[k] === false), c: av.section ? { ...av.section, at: n(av.section.at) } : null, e: n(av.explode), m: av.mode, v: av.variants ? 1 : 0, k: [a.yaw, a.pitch, a.dist, a.tx, a.ty, a.tz].map((s) => n(s.to)) }
  return btoa(JSON.stringify(q)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function openView(s: string) {
  try {
    const q = JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/'))) as Packed, ok = (l: unknown): number[] => (Array.isArray(l) ? l.filter((i): i is number => Number.isInteger(i) && !!B[i as number]) : [])
    setView({ peel: Math.min(7, Math.max(0, +q.p || 0)), selected: ok(q.s), isolate: ok(q.i), hidden: ok(q.h), xray: !!q.x, region: q.r || 'all', systems: Object.fromEntries((q.o ?? []).map((k) => [k, false])), section: q.c, explode: +q.e || 0, mode: q.m === 'action' ? 'action' : 'tissue', variants: !!q.v })
    const a = atlas(), k = q.k
    if (Array.isArray(k) && k.length === 6 && k.every(Number.isFinite)) { ;[a.yaw, a.pitch, a.dist, a.tx, a.ty, a.tz].forEach((sp, i) => (sp.to = k[i]!)); a.touch() }
    return true
  } catch { return false }
}
