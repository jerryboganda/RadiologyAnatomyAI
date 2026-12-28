import { createSignal } from 'solid-js'
import type { Region } from '../lib/body'
export type Plate = { id: string; title: string; region: Region; w: number; h: number; stereo?: boolean; pins: { n: string; x: number; y: number }[] }
const [list, setList] = createSignal<Plate[]>([]), [fixed, setFixed] = createSignal<Record<string, Plate['pins']>>({})
export { setFixed }
/** Every plate, with the landmarks reviewers have published on top. */
export const plates = () => list().map((p) => (fixed()[p.id] ? { ...p, pins: fixed()[p.id]! } : p))
let p: Promise<Plate[]> | undefined
export const loadPlates = () => raw().then(plates)
/** The plates as they ship, before anything reviewers changed. */
export const raw = () => (p ??= fetch('/data/plates/plates.json').then((r) => { if (!r.ok) throw new Error(`Plates: ${r.status}`); return r.json() as Promise<Plate[]> }).then((l) => { setList(l); return l }).catch((e) => { p = undefined; throw e }))
export const plateSrc = (id: string, v: '' | 'r' | 't' = '') => `/data/plates/${id}${v ? `.${v}` : ''}.webp`
