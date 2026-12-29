/** Who stands behind an item. A check covers the words it was given to and nothing newer, so a corrected item is unchecked until somebody looks again. */
import { createSignal } from 'solid-js'
import ai from '../content/checks.json'

export type Cite = { text: string; url?: string }
export type Seal = { by: 'radiologist' | 'ai'; name: string; at: number | string }
type Checks = { name: string; items: Record<string, { sum: string; at: string; sources?: Cite[] } | undefined> }
/** The second reader's results, made by `tests/checks.test.ts`, which also refuses a check whose words have changed since. */
export const AI = ai as Checks
const [signed, setSigned] = createSignal<Record<string, { name: string; at: number } | undefined>>({}), [changed, setChanged] = createSignal<string[]>([]), [cites, setCites] = createSignal<Record<string, Record<string, Cite[]> | undefined>>({})
export function seals(s: Record<string, { name: string; at: number }>, c: string[], q: Record<string, Record<string, Cite[]>>) { setSigned(s); setChanged(c); setCites(q) }
export function sealOf(id: string): Seal | undefined {
  const s = signed()[id]; if (s) return { by: 'radiologist', ...s }
  const a = AI.items[id]; return a && !changed().includes(id) ? { by: 'ai', name: AI.name, at: Date.parse(a.at) } : undefined
}
/** Where the statements come from. What reviewers named goes first. */
export const sourcesOf = (id: string): Cite[] => { const seen = new Set<string>(); return [...Object.values(cites()[id] ?? {}).flat(), ...(AI.items[id]?.sources ?? [])].filter((c) => { const k = c.url || c.text; return !seen.has(k) && seen.add(k) }) }

/** Drafts the server set aside because somebody else had saved first, until their author says what to do. */
export type Clash = { ver: number; by: string }
export const [clash, setClash] = createSignal<Record<string, Clash | undefined>>({})
