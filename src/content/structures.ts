import { createSignal } from 'solid-js'
import raw from './structures.txt?raw'
import { topics, type Topic } from '../lib/body'

/** Original text written for Strata. Still needs sign-off by a qualified anatomist before release. */
export type Entry = { id: string; title: string; parts: string[]; is: string; about?: string; from?: string; to?: string; nerve?: string; root?: string; does?: string; joins?: string; clinic?: string; scan?: string }
export function parseEntries(text: string): Entry[] {
  return text.split(/^# /m).slice(1).map((b) => {
    const [h, ...rest] = b.trim().split('\n'), [id, title, parts] = h!.split('|').map((x) => x.trim())
    const e: Record<string, unknown> = { id, title, parts: parts!.split(',').map((x) => x.trim()) }
    for (const l of rest) { const k = l.indexOf(':'); e[l.slice(0, k).trim()] = l.slice(k + 1).trim() }
    return e as Entry
  })
}
export const ENTRIES = parseEntries(raw)
const byPart = new Map<string, Entry>()
for (const e of ENTRIES) { byPart.set(e.id, e); for (const p of e.parts) byPart.set(p, e) }
const [patches, setPatches] = createSignal<Record<string, Partial<Entry>>>({})
export { setPatches }
/** The entry for a structure, with wording that reviewers have published since. */
export const entryFor = (slug: string): Entry | undefined => { const e = byPart.get(slug), x = e && patches()[e.id]; return x ? { ...e!, ...x } : e }
/** The atlas pieces behind an entry: every head of a muscle, for example. */
export const partsOf = (slug: string): Topic[] => { const e = entryFor(slug); const l = (e?.parts ?? [slug]).map((p) => topics.get(p)).filter((t): t is Topic => !!t); return l }
export const FIELDS: [keyof Entry, string][] = [['from', 'Origin'], ['to', 'Insertion'], ['nerve', 'Nerve supply'], ['root', 'Roots'], ['does', 'Action'], ['joins', 'Joins']]
