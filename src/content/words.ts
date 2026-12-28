/** The words of a lesson, one by one, so that reviewers can correct them and learners get the correction. */
import { createSignal } from 'solid-js'
import { ENTRIES, type Entry } from './structures'
import { lesson, LESSONS } from './lessons'
import { MODELS } from './models'

const [patches, setLessons] = createSignal<Record<string, Record<string, string> | undefined>>({})
export { setLessons }
export type Words = { title: string; keys: [string, string][]; base: Record<string, string | undefined> }
export function lessonWords(id: string): Words | undefined {
  const l = lesson(id), m = MODELS[id]; if (!l || !m) return
  const all: [string, string, string | undefined][] = [['title', 'Title', l.title], ['about', 'Summary', l.about], ...m.presets.map((p, i): [string, string, string] => [`try-${i + 1}`, `Try: ${p.label}`, p.say]), ...m.steps.flatMap((s, i): [string, string, string | undefined][] => [[`step-${i + 1}-title`, `Step ${i + 1}, title`, s.title], [`step-${i + 1}`, `Step ${i + 1}, text`, s.text], [`step-${i + 1}-task`, `Step ${i + 1}, task`, s.task]]), ['basis', 'Basis of the model', m.basis]]
  return { title: l.title, keys: all.filter((x) => x[2]).map(([k, t]) => [k, t]), base: Object.fromEntries(all.map(([k, , v]) => [k, v])) }
}
/** One piece of a lesson as learners read it. */
export const said = (id: string, key: string, was: string) => patches()[id]?.[key] ?? was
export const titled = (id: string) => said(id, 'title', LESSONS.find((l) => l.id === id)?.title ?? '')
const NAMES: [keyof Entry, string][] = [['is', 'In one line'], ['about', 'About'], ['from', 'Origin'], ['to', 'Insertion'], ['nerve', 'Nerve supply'], ['does', 'Action'], ['clinic', 'In the clinic'], ['scan', 'On a scan'], ...(__PREVIEW__ ? [] : [['root', 'Roots'], ['joins', 'Joins']] as [keyof Entry, string][])]
export function entryWords(id: string): Words | undefined { const e = ENTRIES.find((x) => x.id === id); return e && { title: e.title, keys: NAMES, base: Object.fromEntries(NAMES.map(([k]) => [k, e[k] as string | undefined])) } }
