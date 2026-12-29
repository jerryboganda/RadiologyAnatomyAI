/** Writing cases: what a reviewer works on, and the lists the server accepts. The server checks all of it again. */
import type { Region } from './body'
import type { Seal } from './checked'
import type { Source } from './cases'
import type { FilmMeta, P2, Win } from './film'
import type { ScanLabel } from '../engine/scan'

export const MODALITIES = ['X-ray', 'CT', 'MRI', 'Ultrasound', 'Mammography', 'Fluoroscopy', 'Nuclear medicine', 'PET-CT'], SPECIALTIES = ['Chest', 'Bones and joints', 'Abdomen', 'Brain and spine', 'Head and neck', 'Breast', 'Heart', 'Vessels', 'Children', 'Emergency', 'Women', 'Urinary tract']
export const LEVELS = ['Core', 'Advanced', 'Expert'], AGES = ['Baby', 'Child', 'Adolescent', 'Young adult', 'Adult', 'Older adult'], LICENCES = ['CC0 1.0', 'Public domain', 'CC BY 4.0', 'CC BY 3.0', 'CC BY 2.5', 'CC BY 2.0', 'CC BY-SA 4.0', 'CC BY-SA 3.0', 'CC BY-SA 2.5', 'CC BY-SA 2.0', 'Unrestricted use', 'Free use with notice', 'Own work', 'Written permission']
export type DStudy = { title: string; when: string; prior: boolean; scan?: string | null; media?: string | null; plane: string; preset: string; second: string; win?: Win | null; keys: { t: string; f: number; win?: Win | null }[] }
export type DFind = { n: string; study: number; near: number; p: P2[]; f?: [number, number] | null; labels: number[]; z?: [number, number] | null; at?: [number, number, number] | null }
export type DChoice = { t: string; ok: boolean; why: string; for: string[]; against: string[]; keep: boolean }
export type Doc = {
  title: string; region: Region | ''; modality: string; specialty: string; level: string; minutes: number; pro: boolean; age: string; history: string; ask: string; normal: boolean
  studies: DStudy[]; finds: DFind[]; signs: { t: string; ok: boolean }[]; describe: string; words: { t: string; any: string[] }[]; dx: DChoice[]; next: DChoice[]; reveal: { t: string; label?: number | null; find?: number | null }[]; teach: string[]; links: { t: string; href: string }[]; sources: { text: string; url: string }[]
}
export type Status = 'draft' | 'review' | 'published' | 'archived'
export type AuthorRow = { id: string; title: string; modality: string; specialty: string; level: string; status: Status; ver: number; at: number; by: string; changed: boolean; scan?: string | null; media?: string | null; seal?: 'radiologist' | 'ai' | null }
export type Draft = { id: string; status: Status; ver: number; doc: Doc; live?: number | null; changed: boolean; by: string; at: number; seal?: Seal | null; notes: { by: string; at: number; said: boolean; text: string }[]; missing: string[] }
export type Edit = { crop?: [number, number, number, number] | null; turn: number }
export type MediaRow = { id: string; name: string; state: 'filling' | 'waiting' | 'working' | 'ready' | 'failed'; why: string; edit: Partial<Edit>; meta?: FilmMeta | null; source: Partial<Source>; files: number; bytes: number; pack: boolean; by: string; at: number }
export type Past = { id: string; ver: number; by: string; at: number; aside: boolean; doc: Doc }
export type Saved = { ver: number; missing?: string[]; aside?: { by: string } }
export type AuthorDoor = {
  list(): Promise<AuthorRow[]>; create(title: string): Promise<string>; read(id: string): Promise<Draft>; versions(id: string): Promise<Past[]>
  /** `over` says that this goes on top of somebody else's newer work on purpose; theirs is kept in the history then. */
  save(id: string, base: number, doc: Doc, o?: { leaving?: boolean; over?: boolean }): Promise<Saved>
  step(id: string, from: Status, to: Status, base: number, text?: string): Promise<void>; say(id: string, text: string): Promise<void>
  media(): Promise<MediaRow[]>; one(id: string): Promise<MediaRow>; drop(id: string): Promise<void>; change(id: string, c: { name?: string; source?: Partial<Source>; edit?: Edit }): Promise<void>
  /** Names and outlines of a case scan. Atlas scans carry theirs, so there is nothing to fetch for them. */
  scan(id: string): Promise<{ names: ScanLabel[]; lab: Uint8Array } | undefined>
  /** Sends the files as they are and asks for them to be prepared. `on` hears how much has gone out, 0 to 1. */
  upload(name: string, files: File[], on: (x: number) => void): Promise<string>
}
export const newStudy = (o: Partial<DStudy> = {}): DStudy => ({ title: '', when: '', prior: false, plane: '', preset: '', second: '', keys: [], ...o })
export const newChoice = (): DChoice => ({ t: '', ok: false, why: '', for: [], against: [], keep: false })
/** Taking a finding or a picture out moves the ones after it up, so everything that points at them has to follow. */
export function cutFind(d: Doc, i: number) { d.finds.splice(i, 1); for (const r of d.reveal) if (typeof r.find === 'number') r.find = r.find === i ? null : r.find > i ? r.find - 1 : r.find }
export function cutStudy(d: Doc, k: number) { for (let i = d.finds.length - 1; i >= 0; i--) if (d.finds[i]!.study === k) cutFind(d, i); for (const f of d.finds) if (f.study > k) f.study--; d.studies.splice(k, 1) }
export function swapStudy(d: Doc, a: number, b: number) { if (!d.studies[a] || !d.studies[b]) return; const s = d.studies[a]!; d.studies[a] = d.studies[b]!; d.studies[b] = s; for (const f of d.finds) f.study = f.study === a ? b : f.study === b ? a : f.study }
const r1 = (x: number) => Math.round(x * 10) / 10
/** An oval in the box between two taps, as an outline. */
export const ovalOutline = (a: P2, b: P2, n = 32): P2[] => Array.from({ length: n }, (_, i) => { const k = (i / n) * 2 * Math.PI; return [r1((a[0] + b[0]) / 2 + (Math.abs(a[0] - b[0]) / 2) * Math.cos(k)), r1((a[1] + b[1]) / 2 + (Math.abs(a[1] - b[1]) / 2) * Math.sin(k))] })
/** The part between two taps, in points of the original, which may be larger than what is on screen. */
export function cropOf(a: P2, b: P2, m: Pick<FilmMeta, 'w' | 'h' | 'was'>): [number, number, number, number] {
  const [W, H] = m.was ?? [m.w, m.h], k = W / m.w, q = H / m.h, x = Math.max(0, Math.floor(Math.min(a[0], b[0]) * k)), y = Math.max(0, Math.floor(Math.min(a[1], b[1]) * q))
  return [x, y, Math.min(W, Math.ceil(Math.max(a[0], b[0]) * k)) - x, Math.min(H, Math.ceil(Math.max(a[1], b[1]) * q)) - y]
}
