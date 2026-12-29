import { describe, expect, it } from 'vitest'
import { angleOf, type FilmMeta, inHU, inOval, inside, lengthOf, middle, ovalOf, undelta, windowsOf } from '../src/lib/film'

/** What the server does before it packs a picture, see `deep` in server/src/convert.rs. */
const delta = (v: number[], w: number) => { const s = v.map((x, i) => (x - (i % w ? v[i - 1]! : i >= w ? v[i - w]! : 0)) & 0xffff); return new Uint8Array([...s.map((x) => x >> 8), ...s.map((x) => x & 255)]) }

describe('a picture as it travels', () => {
  it('comes back point by point', () => { const v = [0, 65535, 1, 40000, 39999, 40256, 7, 7, 32768, 0, 512, 255]; for (const w of [3, 4, 6]) expect([...undelta(delta(v, w), w, v.length / w)]).toEqual(v) })
  it('says when a part is missing', () => { expect(() => undelta(new Uint8Array(7), 2, 2)).toThrow('incomplete') })
})
describe('measuring against known sizes', () => {
  it('a length, with points that are not square', () => { expect(lengthOf([10, 10], [40, 50])).toBe(50); expect(lengthOf([0, 0], [100, 0], [0.143, 0.143])).toBeCloseTo(14.3, 9); expect(lengthOf([0, 0], [30, 20], [1, 2])).toBe(50) })
  it('an angle, whichever arm comes first', () => { expect(angleOf([10, 0], [0, 0], [0, 10])).toBeCloseTo(90, 9); expect(angleOf([0, 10], [0, 0], [10, 0])).toBeCloseTo(90, 9); expect(angleOf([10, 0], [0, 0], [-10, 0])).toBeCloseTo(180, 9); expect(angleOf([10, 0], [0, 0], [10, 10])).toBeCloseTo(45, 9); expect(angleOf([10, 0], [0, 0], [10, 5], [1, 2])).toBeCloseTo(45, 9) })
  it('an oval and what lies in it', () => {
    expect(ovalOf([0, 0], [20, 10])).toBeCloseTo(Math.PI * 50, 9); expect(ovalOf([20, 10], [0, 0], [0.5, 0.5])).toBeCloseTo(Math.PI * 12.5, 9)
    const s = inOval([0, 0], [200, 100], 400, 400, (x) => x)!; expect(s.n / (Math.PI * 5000)).toBeCloseTo(1, 2); expect(s.mean).toBeCloseTo(99.5, 1); expect(s.sd).toBeCloseTo(50, 0); expect(s.lo).toBeGreaterThanOrEqual(0); expect(s.hi).toBeLessThan(200)
    expect(inOval([5, 5], [5, 5], 10, 10, () => 1)).toBeUndefined(); expect(inOval([-50, -50], [-10, -10], 10, 10, () => 1)).toBeUndefined()
  })
  it('inside and middle of an outline', () => { const p: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]]; expect(inside(p, [5, 5])).toBe(true); expect(inside(p, [15, 5])).toBe(false); expect(middle(p)).toEqual([5, 5]) })
})
it('a CT series keeps its usual windows and HU; a film, and a CT saved as a picture, do not', () => { const m = { w: 1, h: 1, n: 1, ch: 1, ext: 'webp', base: 0, k: 1, win: { c: 128, w: 256 }, inv: false } as FilmMeta, ct = [{ label: 'Bone', c: 480, w: 2000 }]; expect(windowsOf({ ...m, mod: 'CT', ext: 'gz' }, undefined, ct).map((x) => x.label)).toEqual(['Standard', 'Bone']); for (const ext of ['webp', 'jpg'] as const) { expect(inHU({ mod: 'CT', ext })).toBe(false); expect(windowsOf({ ...m, mod: 'CT', ext }, undefined, ct).map((x) => x.label)).not.toContain('Bone') } expect(inHU({ mod: 'CT', ext: 'gz' })).toBe(true); expect(inHU({ mod: 'MRI', ext: 'gz' })).toBe(false); expect(windowsOf(m, undefined, ct).map((x) => x.label)).toContain('Dark areas') })
