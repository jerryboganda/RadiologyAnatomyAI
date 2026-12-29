/** Radiology cases as the server hands them out: a list for everybody, and one step of one case at a time for the person who reads it. */
import { createSignal } from 'solid-js'
import type { Region } from './body'
import type { Cite, Seal } from './checked'
import { type Card, shelf } from './shapes'
import { type FilmMeta, type P2, thumbOf, type Win } from './film'
import { thumb } from './scans'
import type { ScanLabel } from '../engine/scan'

/** What the list shows. It says nothing about the diagnosis, and no `seal` means that nobody has checked it. */
export type CaseRow = { id: string; n: number; title: string; region: Region; modality: string; specialty: string; level: 'Core' | 'Advanced' | 'Expert'; minutes: number; pro?: boolean; age: string; history: string; scan?: string; media?: string; at: number; seal?: Seal }
export const [cases, setCases] = createSignal<CaseRow[]>([])
shelf.list = cases
export const caseThumb = (c: Pick<CaseRow, 'scan' | 'media'>) => (c.media ? thumbOf(c.media) : thumb(c.scan ?? '', 'a'))

export type Source = { title: string; author: string; url: string; licence: string; note: string; checked: string }
export type Key = { t: string; f: number; win?: Win | null }
export type Study = { title: string; when?: string; prior?: boolean; plane?: string; preset?: string; second?: string; win?: Win | null; scan?: string; media?: { id: string; meta: FilmMeta; source?: Source }; keys?: Key[] }
export type Find = { n: string; study: number; p: P2[]; f?: [number, number] | null; labels: number[]; at?: [number, number, number] | null }
export type Choice = { t: string; ok: boolean; why: string; for?: string[]; against?: string[]; keep?: boolean }
export type Mark = { study: number; v?: [number, number, number]; f?: number; x?: number; y?: number }
/** One try at finding it: where, whether it was right, and how far away in millimetres when that is known. `none` stands for "nothing abnormal". */
export type Tried = Mark & { ok: boolean; mm?: number | null; none?: boolean }
export type Answer = { signs: number[]; dx?: number | null; also: number[]; next?: number | null; text: string; sure?: number | null }
export type Score = { look: [number, number]; signs: [number, number]; dx: [number, number]; next: [number, number]; total: number }
/** Everything a learner may see at this point. `think` arrives when looking is over, `done` with the marked answer. */
export type Room = {
  attempt: string; id: string; n: number; stage: 'look' | 'think' | 'done'; tries: number; found: boolean; counts: boolean; marks: Tried[]
  title: string; region: Region; modality: string; specialty: string; level: string; minutes: number; age: string; history: string; ask: string; studies: Study[]
  /** The answers in the order shown. What is sent back are places in these lists. */
  think?: { signs: string[]; dx: string[]; next: string[]; finds: Find[]; labels: Record<string, ScanLabel[]>; write: boolean; normal: boolean }
  /** From here on everything is in the order of the case. */
  done?: { score: Score; answer: Answer; normal: boolean; signs: { t: string; ok: boolean }[]; dx: Choice[]; next: Choice[]; describe: string; words: { t: string; hit: boolean }[]; reveal: { t: string; label?: number | null; find?: number | null }[]; teach: string[]; links: { t: string; href: string }[]; sources: Cite[]; cards: Card[] }
}
/** The case on screen, once its answer is out, so that the tutor can talk about it. */
export const [shownCase, setShownCase] = createSignal<Room>()
export type Start = { resume?: string; again?: boolean; preview?: boolean }
export type CaseDoor = {
  start(id: string, o?: Start): Promise<Room>
  look(r: Room, a: { mark: Mark } | { none: true } | { show: true }): Promise<Room>
  decide(r: Room, a: Answer): Promise<Room>
  /** The outlines of a case scan, once looking for them is over. */
  outlines(r: Room, study: number): Promise<Uint8Array>
  /** What a picture is, for a card that knows only its name. */
  about(media: string): Promise<FilmMeta>
}
