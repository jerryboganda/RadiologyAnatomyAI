/** Pure scoring rules, kept apart from the screens so they can be tested. */
type V3 = [number, number, number]

/** Distance in millimetres from a tapped voxel to the closest voxel carrying one of `want`, or Infinity past `max`. */
export function nearest(lab: Uint8Array, dim: V3, mm: V3, at: V3, want: number[], max = 40, zone?: [number, number]) {
  const R = mm.map((m) => Math.ceil(max / m)), p = at.map(Math.floor), hit = new Uint8Array(256); for (const w of want) hit[w] = 1
  let best = Infinity
  for (let z = Math.max(0, p[2]! - R[2]!, zone?.[0] ?? 0); z <= Math.min(dim[2] - 1, p[2]! + R[2]!, zone?.[1] ?? 1e9); z++) for (let y = Math.max(0, p[1]! - R[1]!); y <= Math.min(dim[1] - 1, p[1]! + R[1]!); y++) for (let x = Math.max(0, p[0]! - R[0]!), o = x + dim[0] * (y + dim[1] * z), e = Math.min(dim[0] - 1, p[0]! + R[0]!); x <= e; x++, o++) {
    if (!hit[lab[o]!]) continue
    const d = ((x - p[0]!) * mm[0]) ** 2 + ((y - p[1]!) * mm[1]) ** 2 + ((z - p[2]!) * mm[2]) ** 2
    if (d < best) best = d
  }
  const d = Math.sqrt(best); return d <= max ? d : Infinity
}

/** A case is worth 100: finding it 40 (20 on a second try), the signs 20, the diagnosis 40. */
export function caseScore(p: { tries: number; found: boolean; signs: boolean[]; picked: number[]; right: boolean }) {
  const look = p.found ? (p.tries <= 1 ? 40 : 20) : 0, ok = p.signs.filter((s, i) => s === p.picked.includes(i)).length
  const signs = Math.round((20 * ok) / Math.max(1, p.signs.length)), think = p.right ? 40 : 0
  return { look, signs, think, total: look + signs + think }
}
