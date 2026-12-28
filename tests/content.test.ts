import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { ingest, searchTopics, topics } from '../src/lib/body'
import { ENTRIES } from '../src/content/structures'
import { inAtlas, WHOLE } from '../src/lib/scans'

beforeAll(() => ingest(JSON.parse(readFileSync('public/data/body/structures.json', 'utf8'))))
describe('structure content', () => {
  it('points every entry at a structure that exists', () => { expect(ENTRIES.flatMap((e) => e.parts.filter((p) => !topics.has(p)).map((p) => `${e.id}: ${p}`))).toEqual([]) })
  it('has unique ids and a summary for each', () => { expect(new Set(ENTRIES.map((e) => e.id)).size).toBe(ENTRIES.length); expect(ENTRIES.every((e) => e.is?.length > 20)).toBe(true) })
  it('finds structures by common, Latin and older names', () => {
    expect(searchTopics('supraspin')[0]?.slug).toBe('supraspinatus-muscle')
    expect(searchTopics('scaphoid')[0]?.slug).toBe('scaphoid-bone')
    expect(searchTopics('peroneal nerve').some((t) => t.slug === 'common-fibular-nerve')).toBe(true)
    expect(searchTopics('esophagus')[0]?.slug).toBe('oesophagus')
    expect(searchTopics('zzzz')).toEqual([])
  })
})
describe('scan outlines that hold several structures', () => {
  it('only names parts the atlas has, and labels and scans that exist', () => {
    for (const [raw, l] of Object.entries(WHOLE)) for (const [, parts, scans] of l) {
      expect(parts.filter((p) => !topics.has(p))).toEqual([])
      for (const s of scans) { const j = JSON.parse(readFileSync(`public/data/scans/${s}/scan.json`, 'utf8')) as { labels: { n: string }[] }; expect([raw, s, j.labels.some((x) => x.n.replace(/_(left|right)$/, '') === raw)]).toEqual([raw, s, true]) }
    }
  })
  it('leads from the chest scan to the thoracic aorta', () => { expect(inAtlas('aorta', 'thorax')).toBe('thoracic-aorta'); expect(inAtlas('aorta', 'abdomen')).toBe('abdominal-aorta') })
})
