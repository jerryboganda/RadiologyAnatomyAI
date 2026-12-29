/** What Strata keeps for a person, and the plan made from it. */
import type { Region } from './body'
import type { Cite } from './checked'
import { pathOf } from './level'
import { addDays, buildPlan, type PlanCase, type PlanDay, readingPlan } from './plan'
import { DAY, type Memory } from './srs'

export type Role = 'learner' | 'reviewer' | 'educator' | 'admin'
export type Card = { id: string; kind: 'structure' | 'scan' | 'plate' | 'fact' | 'case'; ref: string; label?: number; front: string; back: string; region: Region; mem?: Memory; added: number }
export type QItem = { prompt: string; ref: string; answer: string; given: string; ok: boolean; kind: string; region: Region }
export type Session = { id: string; at: number; mode: string; title: string; total: number; correct: number; seconds: number; items: QItem[] }
export type Upload = { id: string; name: string; size: number; at: number; status: 'uploading' | 'cleaning' | 'segmenting' | 'ready' | 'failed'; progress: number; scan: string; error?: string }
export type Note = { id: string; ref: string; title: string; text: string; at: number }
export type SavedView = { id: string; title: string; at: number; query: string; view: string }
export type Notice = { id: string; at: number; title: string; body: string; href: string; read: boolean; to?: Role }
export type ReviewItem = { id: string; type: 'plate' | 'labels' | 'text' | 'lesson'; /** the version on screen, so that nobody writes over somebody else */ ver?: number; cites?: Record<string, Cite[]>; ref: string; title: string; region: Region; by: string; at: number; status: 'waiting' | 'changes' | 'approved' | 'published'; priority: 'high' | 'normal'; comments: { by: string; at: number; text: string; vox?: [number, number, number]; where?: string }[]; history: { by: string; at: number; text: string }[]; pins?: { n: string; x: number; y: number }[]; label?: number; checks?: Record<string, boolean>; text?: Record<string, string> }
export type Student = { id: string; name: string; email: string; mastery: Record<Region, number>; last: number; streak: number }
export type Assignment = { id: string; title: string; mode: string; regions: Region[]; count: number; due: string; status: 'draft' | 'open' | 'closed'; ref?: string; results: Record<string, { score: number; at: number } | undefined>; /** what the class got wrong most, share of the answers */ hard?: { n: string; v: number }[] }
export type Klass = { id: string; name: string; term: string; code: string; students: Student[]; assignments: Assignment[] }
export type User = { id: string; name: string; email: string; role: Role; plan: 'Free' | 'Pro' | 'Campus'; status: 'active' | 'invited' | 'suspended'; joined: number; last: number; country: string; radiologist?: boolean }
/** A mistake somebody found, or a question. `mail` is there for administrators only; `member` says an answer can reach them inside Strata. */
export type Report = { id: string; about: string; title: string; href: string; text: string; at: number; by: string; member: boolean; mail: string; done: boolean; answer: string; closer: string }
export type Fault = { kind: 'server' | 'page'; place: string; said: string; n: number; first: number; last: number }
export type Audit = { id: string; at: number; who: string; action: string; target: string }
export type Payment = { id: string; user: string; at: number; amount: number; cycle: 'month' | 'year'; status: 'Paid' | 'Failed' | 'Refunded' }
export type DB = {
  v: number; signedIn: boolean; onboarded: boolean; role: Role
  me: { name: string; email: string; stage: string; goal: string; avatar: string }
  /** the people behind the other roles in this preview */
  others: Partial<Record<Role, DB['me']>>
  plan: { tier: 'Free' | 'Pro'; cycle: 'month' | 'year'; renews: string | null; card: string | null; cancelled: boolean; invoices: { id: string; at: number; amount: string; status: 'Paid' | 'Refunded' }[] }
  study: { exam: string; minutes: number; rest: number[]; focus: Region[]; mastery: Record<Region, number>; days: PlanDay[]; streak: number; active: string[]; /** fields of radiology somebody cares about, and the exam they work towards */ subs?: string[]; target?: string }
  cards: Card[]; sessions: Session[]; recent: { ref: string; title: string; kind: string; href: string; at: number }[]; notes: Note[]; views: SavedView[]; uploads: Upload[]; notices: Notice[]
  chat: { id: string; who: 'me' | 'tutor'; text: string; at: number; chips?: { label: string; say?: string; href?: string }[]; did?: string }[]
  physio: Record<string, { done: number[] }>; cases: Record<string, { at: number; score: number }>; offline: Record<string, 'saved' | number>
  prefs: { reminders: boolean; reminderAt: string; weekly: boolean; product: boolean }
  reviews: ReviewItem[]; classes: Klass[]; /** classes that asked this learner in */ invites?: { id: string; name: string; by: string }[]; users: User[]; audit: Audit[]; payments: Payment[]; hidden: string[]; tipsSeen: string[]
}

/** mulberry32: the same records on every reset */
export const rng = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const R: Region[] = ['head', 'neck', 'thorax', 'back', 'abdomen', 'pelvis', 'upper-limb', 'lower-limb']
export const REGION_IDS = R

/** The cases a plan can choose from. The list of cases hands itself in once it is loaded. */
export const shelf = { list: (): (PlanCase & { seal?: unknown; pro?: boolean })[] => [] }
/** A plan for this person: what they study, their cards, who they are and what they have read. */
export function planFor(d: { study: DB['study']; cards: Card[]; me?: Pick<DB['me'], 'stage'>; cases?: DB['cases']; plan?: Pick<DB['plan'], 'tier'> }, today = new Date()) {
  const { study: s, cards } = d, stage = d.me?.stage ?? '', reads = pathOf(stage) !== 'student'
  const due = Array.from({ length: 14 }, (_, i) => { const end = addDays(today, i).setHours(23, 59, 59), start = i ? addDays(today, i).setHours(0, 0, 0) : 0; return cards.filter((c) => c.mem && c.mem.due >= start && c.mem.due <= end).length || (i && cards.length && !reads ? 6 + ((i * 5) % 9) : 0) })
  const base = { today, days: 14, exam: s.exam, minutes: s.minutes, restDays: s.rest, focus: s.focus, mastery: s.mastery, dueByDay: due }
  return reads ? readingPlan({ ...base, stage, subs: s.subs ?? [], target: s.target, shelf: shelf.list().filter((c) => c.seal && !d.cases?.[c.id] && (!c.pro || d.plan?.tier === 'Pro')) }) : buildPlan(base)
}
export { DAY }
