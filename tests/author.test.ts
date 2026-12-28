import { expect, test } from 'vitest'
import { cropOf, cutFind, cutStudy, type Doc, newStudy, ovalOutline, swapStudy } from '../src/lib/author'
import { inside } from '../src/lib/film'

const find = (n: string, study: number) => ({ n, study, near: 0, p: [], labels: [] })
const doc = () => ({ studies: [newStudy({ title: 'a' }), newStudy({ title: 'b' }), newStudy({ title: 'c' })], finds: [find('a1', 0), find('b1', 1), find('c1', 2), find('b2', 1)], reveal: [{ t: 'x', find: 3 }, { t: 'y', find: 1 }, { t: 'z', find: 2 }, { t: 'w', find: null }] }) as unknown as Doc
const points = (d: Doc) => d.reveal.map((r) => (typeof r.find === 'number' ? d.finds[r.find]!.n : null))

test('explanations keep pointing at the same finding when another one goes', () => {
  const d = doc(); expect(points(d)).toEqual(['b2', 'b1', 'c1', null]); cutFind(d, 1); expect(points(d)).toEqual(['b2', null, 'c1', null])
})
test('a picture takes its findings with it, and the rest stay on their pictures', () => {
  const d = doc(); cutStudy(d, 1); expect(d.studies.map((s) => s.title)).toEqual(['a', 'c']); expect(d.finds.map((f) => [f.n, d.studies[f.study]!.title])).toEqual([['a1', 'a'], ['c1', 'c']]); expect(points(d)).toEqual([null, null, 'c1', null])
})
test('findings move with their picture', () => {
  const d = doc(); swapStudy(d, 0, 1); expect(d.finds.map((f) => [f.n, d.studies[f.study]!.title])).toEqual([['a1', 'a'], ['b1', 'b'], ['c1', 'c'], ['b2', 'b']]); swapStudy(d, 0, 7); expect(d.studies.length).toBe(3)
})
test('a crop is given in points of the original and stays inside it', () => {
  expect(cropOf([100, 50], [20, 250], { w: 500, h: 400, was: [5000, 4000] })).toEqual([200, 500, 800, 2000]); expect(cropOf([-8, 10], [600, 90], { w: 500, h: 400 })).toEqual([0, 10, 500, 80])
})
test('an oval outline holds its middle and not its corners', () => { const o = ovalOutline([10, 10], [50, 30]); expect(inside(o, [30, 20])).toBe(true); expect(inside(o, [12, 11])).toBe(false) })
