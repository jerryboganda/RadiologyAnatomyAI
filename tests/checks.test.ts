/**
 * An AI check is only worth something for the exact words it was given to. This refuses any check whose item has changed since.
 * To take in new results: CHECKS="a.json;b.json" npx vitest run tests/checks.test.ts
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LESSONS } from '../src/content/lessons'
import { GUIDES, KINDS } from '../src/content/guides'
import { ENTRIES } from '../src/content/structures'
import { lessonWords } from '../src/content/words'
import { AI, type Cite, sealOf, seals, sourcesOf } from '../src/lib/checked'

type Row = { kind?: 'lesson' | 'guide'; id: string; verdict: 'pass' | 'fix'; sources: Cite[] }
const what = new Map<string, unknown>([...ENTRIES.map((e): [string, unknown] => [`text-${e.id}`, e]), ...LESSONS.map((l): [string, unknown] => [`lesson-${l.id}`, lessonWords(l.id)!.base]), ...GUIDES.map((g): [string, unknown] => [`guide-${g.id}`, g])])
const sum = (id: string) => createHash('sha256').update(JSON.stringify(what.get(id))).digest('hex').slice(0, 16), FILE = 'src/content/checks.json'

describe('what the second reader checked', () => {
  it.runIf(process.env.CHECKS)('takes in new results', () => {
    const f = JSON.parse(readFileSync(FILE, 'utf8')) as { name: string; items: Record<string, unknown> }
    for (const p of process.env.CHECKS!.split(';')) { const r = JSON.parse(readFileSync(p, 'utf8')) as { date: string; items: Row[] }; for (const x of r.items) { const id = `${x.kind ?? 'text'}-${x.id}`; expect(what.has(id), id).toBe(true); if (x.verdict === 'pass') f.items[id] = { sum: sum(id), at: r.date, ...(x.sources.length ? { sources: x.sources } : {}) }; else delete f.items[id] } }
    writeFileSync(FILE, `${JSON.stringify({ name: f.name, items: Object.fromEntries(Object.entries(f.items).sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 1)}\n`)
  })
  it('still says what it said when it was checked', () => {
    const f = JSON.parse(readFileSync(FILE, 'utf8')) as { items: Record<string, { sum: string; at: string; sources?: Cite[] }> }
    expect(Object.entries(f.items).filter(([id, c]) => !what.has(id) || c.sum !== sum(id)).map(([id]) => id)).toEqual([])
    for (const [id, c] of Object.entries(f.items)) { expect(c.at, id).toMatch(/^\d{4}-\d\d-\d\d$/); for (const s of c.sources ?? []) expect(s.url, id).toMatch(/^https:\/\/\S+$/) }
  })
})

/** Pages to look things up. */
describe('the reading guides', () => {
  it('are complete, name their sources and hold whole tables', () => {
    expect(new Set(GUIDES.map((g) => g.id)).size).toBe(GUIDES.length)
    for (const g of GUIDES) {
      expect(KINDS, g.id).toContain(g.kind); expect(g.id).toMatch(/^[a-z][a-z-]+$/); expect(g.is.length, g.id).toBeGreaterThan(20); expect(g.parts.length, g.id).toBeGreaterThan(0); expect(g.src.length, g.id).toBeGreaterThan(0); for (const s of g.src) expect(s.url, g.id).toMatch(/^https:\/\/\S+$/)
      for (const p of g.parts) { expect(p.body.length, `${g.id}: ${p.h}`).toBeGreaterThan(0); for (const b of p.body) if ('rows' in b) { expect(b.rows.length, g.id).toBeGreaterThan(1); expect(new Set(b.rows.map((r) => r.length)).size, `${g.id}: ${JSON.stringify(b.rows)}`).toBe(1) } }
    }
  })
})

/** Cases are checked as whole files. The server refuses a check whose sum does not fit in the same way. */
describe('the cases that ship with Strata', () => {
  const DIR = 'cases/pack', all = new Map(readdirSync(DIR).map((f) => { const t = readFileSync(`${DIR}/${f}`, 'utf8').replaceAll('\r\n', '\n'); return [(JSON.parse(t) as { id: string }).id, createHash('sha256').update(t).digest('hex').slice(0, 16)] })), CASES = 'cases/checks.json'
  it.runIf(process.env.CASE_CHECKS)('takes in new results', () => {
    const f = JSON.parse(readFileSync(CASES, 'utf8')) as { name: string; items: Record<string, unknown> }
    for (const p of process.env.CASE_CHECKS!.split(';')) { const r = JSON.parse(readFileSync(p, 'utf8')) as { date: string; items: Row[] }; for (const x of r.items) { expect(all.has(x.id), x.id).toBe(true); if (x.verdict === 'pass') f.items[x.id] = { sum: all.get(x.id), at: r.date }; else delete f.items[x.id] } }
    writeFileSync(CASES, `${JSON.stringify({ name: f.name, items: Object.fromEntries(Object.entries(f.items).sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 1)}\n`)
  })
  it('still say what they said when they were checked', () => {
    const f = JSON.parse(readFileSync(CASES, 'utf8')) as { name: string; items: Record<string, { sum: string; at: string }> }; expect(f.name).toBeTruthy()
    expect(Object.entries(f.items).filter(([id, c]) => all.get(id) !== c.sum || !/^\d{4}-\d\d-\d\d$/.test(c.at)).map(([id]) => id)).toEqual([])
  })
})

/** Anatomy questions: a ring on a picture and five names. The sum covers the picture, the place and all the words. */
describe('the anatomy questions that ship with Strata', () => {
  type Spot = { id: string; media: string; title: string; at: [number, number]; q: string; opts: string[]; note: string; slug: string; region: string; modality: string; seen: string; sum: string }
  const f = JSON.parse(readFileSync('cases/spots.json', 'utf8')) as { name: string; items: Spot[] }, meta = (m: string) => JSON.parse(readFileSync(`cases/media/${m}/meta.json`, 'utf8')) as { meta: { w: number; h: number }; source: { author: string; url: string; licence: string } }
  it('still say what they said when they were checked', () => {
    expect(f.name).toBeTruthy(); expect(new Set(f.items.map((x) => x.id)).size).toBe(f.items.length)
    expect(f.items.filter((x) => !/^\d{4}-\d\d-\d\d$/.test(x.seen) || x.sum !== createHash('sha256').update(JSON.stringify([x.media, x.at, x.q, x.opts, x.note])).digest('hex').slice(0, 16)).map((x) => x.id)).toEqual([])
  })
  it('have five different names, a place on a picture with a source, and links that lead somewhere', () => {
    const known = new Set(ENTRIES.map((e) => e.id))
    for (const x of f.items) { const m = meta(x.media); expect(new Set(x.opts).size, x.id).toBe(5); expect(x.at[0] > 0 && x.at[1] > 0 && x.at[0] < m.meta.w && x.at[1] < m.meta.h, x.id).toBe(true); expect(m.source.author && m.source.url && m.source.licence, x.id).toBeTruthy(); expect(!x.slug || known.has(x.slug), `${x.id} ${x.slug}`).toBe(true); expect(x.note.length, x.id).toBeGreaterThan(20) }
  })
})

describe('what a learner reads under an item', () => {
  const id = 'text-example', at = Date.UTC(2026, 11, 29)
  it('names the AI as an AI, and only for the words it read', () => {
    seals({}, [], {}); expect(sealOf(id)).toBeUndefined()
    AI.items[id] = { sum: 'x', at: '2026-12-29', sources: [{ text: 'Open book', url: 'https://example.org/b' }] }; expect(sealOf(id)).toEqual({ by: 'ai', name: AI.name, at })
    seals({}, [id], {}); expect(sealOf(id), 'corrected since').toBeUndefined(); seals({ [id]: { name: 'Dr Example', at: 5 } }, [id], {}); expect(sealOf(id)).toEqual({ by: 'radiologist', name: 'Dr Example', at: 5 })
    seals({}, [], { [id]: { is: [{ text: 'Reviewer source' }, { text: 'Open book', url: 'https://example.org/b' }] } }); expect(sourcesOf(id).map((c) => c.text)).toEqual(['Reviewer source', 'Open book']); delete AI.items[id]; seals({}, [], {})
  })
})
