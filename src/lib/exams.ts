/** Practice exams as the server hands them out. What is right arrives only when the exam is over. */
import type { Seal } from './checked'
import type { Find, Mark, Study } from './cases'

export type Mode = 'daily' | 'read' | 'rapid' | 'spot' | 'best' | 'short' | 'long' | 'oral'
export type Kind = 'read' | 'dx' | 'next' | 'report' | 'oral' | 'spot'
/** `secs` is the time for one question when the clock runs. `like` names the exam whose public format it follows. */
export type ModeInfo = { id: Mode; t: string; s: string; like?: string; unit: [string, string]; n: number[]; secs: number; always?: boolean; fixed?: 'X-ray' }
export const MODES: ModeInfo[] = [
  { id: 'daily', t: 'Five for today', s: 'Two films to call, two questions and one structure. The same for everybody, new every day.', unit: ['question', 'questions'], n: [5], secs: 0 },
  { id: 'read', t: 'Normal or not', s: 'Call each examination normal or abnormal, and show the place. Some are normal.', unit: ['examination', 'examinations'], n: [5, 10, 20, 30], secs: 0 },
  { id: 'rapid', t: 'Rapid reading', s: 'The same against the clock, one minute each. It trains your eye and is not copied from an exam.', unit: ['examination', 'examinations'], n: [10, 20, 30], secs: 60, always: true },
  { id: 'spot', t: 'Name the structure', s: 'One marked place on each picture, five names. Normal anatomy only.', like: 'In the style of FRCR Part 1 anatomy, which gives 90 minutes for 100 pictures. There you write the name yourself.', unit: ['picture', 'pictures'], n: [10, 20, 40], secs: 54 },
  { id: 'best', t: 'Single best answer', s: 'The most likely diagnosis, or the best next step.', like: 'In the style of the FRCR Part 2A papers, which give 3 hours for 120 questions.', unit: ['question', 'questions'], n: [10, 20, 40], secs: 90 },
  { id: 'short', t: 'Short reports', s: 'Write a short report on an X-ray, then choose the diagnosis and the next step.', like: 'In the style of the short cases in FRCR Part 2B, which give 120 minutes for 25 X-rays.', unit: ['report', 'reports'], n: [3, 5, 10, 25], secs: 288, fixed: 'X-ray' },
  { id: 'long', t: 'Long cases', s: 'Report whole studies, CT and MRI first.', like: 'In the style of the long cases in FRCR Part 2B, which give 75 minutes for 6 cases.', unit: ['case', 'cases'], n: [1, 2, 4, 6], secs: 750 },
  { id: 'oral', t: 'Spoken exam', s: 'The questions of an examiner about one case, one after the other. Say your answer aloud, write down its main points, and compare.', unit: ['case', 'cases'], n: [1, 2, 4, 6], secs: 0 },
]
export const modeOf = (id: string) => MODES.find((m) => m.id === id) ?? MODES[1]!
/** The official pages the formats were read on, and when. */
export const FORMATS = { read: '29 December 2026', links: [{ t: 'FRCR Part 1', href: 'https://www.rcr.ac.uk/exams-training/rcr-exams/clinical-radiology-exams/frcr-part-1-radiology-cr1/' }, { t: 'FRCR Part 2A', href: 'https://www.rcr.ac.uk/exams-training/rcr-exams/clinical-radiology-exams/frcr-part-2a-radiology-cr2a/' }, { t: 'FRCR Part 2B', href: 'https://www.rcr.ac.uk/exams-training/rcr-exams/clinical-radiology-exams/frcr-part-2b-radiology-cr2b/' }] }

export type Said = { text: string; ticks: boolean[] }
export type Mine = { normal?: boolean; mark?: Mark; pick?: number; next?: number; sure?: number; said?: Said[]; ms?: number }
export type Past = { q: string; text: string; model: string; points: { t: string; ok: boolean }[] }
/** `key` holds what is right, in the order the choices were shown. */
export type Key = { normal?: boolean; placed?: boolean; describe?: string; reveal?: string[]; pick?: number | null; next?: number | null; why?: string[]; whyNext?: string[]; words?: { t: string; hit: boolean }[]; id?: string; note?: string; slug?: string; seal?: Seal }
export type Item = { k: Kind; mine: Mine; gone?: boolean; q?: string; modality?: string; age?: string; history?: string; studies?: Study[]; at?: { f: number; x: number; y: number }; opts?: string[]; nexts?: string[]; of?: number; past?: Past[]; case?: { id: string; title: string }; name?: string; finds?: Find[]; key?: Key }
export type Done = { k: Kind; n: string; ok: boolean; got: number; own: boolean; answered: boolean; sure?: number | null; ms: number; specialty: string; modality: string; topic: string; normal?: boolean | null; called?: boolean | null; placed?: boolean | null }
export type Result = { total: number; right: number; of: number; items: Done[] }
/** Times are the server's. `now` says what its clock showed when it answered. */
export type Sitting = { id: string; mode: Mode; started: number; ends: number | null; now: number; done: boolean; task: boolean; result: Result | null; items: Item[] }
export type Row = { id: string; mode: Mode; of: number; answered: number; started: number; ends: number | null; ended: number | null; total: number | null; today: boolean; /** time spent on it, in seconds */ secs?: number }
export type Shelf = { list: Row[]; have: { specialty: string; modality: string; n: number }[]; spots: number }
type Share = { k: string; n: number; ok: number }
export type Stats = { n: number; ok: number; specialty: Share[]; modality: Share[]; topic: Share[]; read: { tp: number; fn: number; tn: number; fp: number; placed: number }; sure: { sure: number; n: number; ok: number }[]; pace: { mode: Mode; seconds: number }[] }
export type Ask = { mode?: Mode; n?: number; timed?: boolean; specialty?: string; modality?: string; task?: string }
export type Put = { i: number; normal?: boolean; mark?: Mark; pick?: number; next?: number; sure?: number; text?: string; ticks?: boolean[]; ms?: number }
export type ExamDoor = {
  list(): Promise<Shelf>
  start(a: Ask): Promise<Sitting>
  read(id: string): Promise<Sitting>
  answer(id: string, a: Put): Promise<Item>
  finish(id: string): Promise<Sitting>
  drop(id: string): Promise<void>
  stats(): Promise<Stats>
}

export const answered = (k: Kind, m: Mine, of = 0) => (k === 'read' ? m.normal !== undefined : k === 'report' ? !!m.said?.length && m.pick !== undefined : k === 'oral' ? (m.said?.length ?? 0) >= of : m.pick !== undefined)
/** 4:05, or 1:15:00 for long ones. */
export const clockText = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), p = (v: number) => String(v).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}` }
export const minutes = (secs: number) => { const m = Math.max(1, Math.round(secs / 60)); return `${m} ${m === 1 ? 'minute' : 'minutes'}` }
const share = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null)
/** Sensitivity and specificity of somebody's own calls, in whole percent, and nothing where there were no films to call. */
export const reading = (r: Stats['read']) => ({ sens: share(r.tp, r.tp + r.fn), spec: share(r.tn, r.tn + r.fp), placed: share(r.placed, r.tp + r.fn) })
/** What somebody's certainty is worth, in words. Fewer than five answers say nothing. */
export function trust(l: Stats['sure']): string {
  const at = (k: number) => { const x = l.find((y) => y.sure === k); return x && x.n >= 5 ? x.ok / x.n : undefined }, sure = at(3), guess = at(1)
  if (sure !== undefined && sure < 0.8) return 'When you are certain, you are wrong more often than you think. Before you commit, name one thing that would change your mind.'
  if (guess !== undefined && guess >= 0.7) return 'Most of your guesses are right. You know more than you think.'
  return sure !== undefined ? 'When you are certain, you are mostly right.' : 'Say how sure you are more often. After five answers at one level you see here how far you can trust it.'
}
