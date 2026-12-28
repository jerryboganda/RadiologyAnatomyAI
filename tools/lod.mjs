// Lighter copies of every structure for when it is small on screen. They reuse the vertices that are already
// downloaded, so each level is only a list of triangles. Run after public/data/body changes: node tools/lod.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'

/** How far a surface may move at each level, in metres. The engine picks the lightest one that stays under half a pixel. */
const LEVELS = [0.0006, 0.0016, 0.004]
const dir = new URL('../public/data/body/', import.meta.url), read = (f) => readFileSync(new URL(f, dir))
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
const man = JSON.parse(read('manifest.json')), all = JSON.parse(read('structures.json')), table = {}
let bytes = 0; const sum = [0, ...LEVELS.map(() => 0)]
for (const [name, { vertices, indices }] of Object.entries(man.chunks)) {
  const vb = new Uint8Array(vertices * 16), ib = new Uint8Array(indices * 4)
  MeshoptDecoder.decodeVertexBuffer(vb, vertices, 16, read(`${name}.v.bin`)); MeshoptDecoder.decodeIndexBuffer(ib, indices, 4, read(`${name}.i.bin`))
  const u16 = new Uint16Array(vb.buffer), i8 = new Int8Array(vb.buffer), idx = new Uint32Array(ib.buffer)
  const list = all.R.map((r, i) => ({ i, ch: all.CH[r[14]], first: r[15], count: r[16] })).filter((s) => s.ch === name).sort((a, b) => a.first - b.first)
  const out = [], counts = LEVELS.map(() => []); let at = 0
  sum[0] += indices
  LEVELS.forEach((err, k) => list.forEach((s) => {
    const src = idx.slice(s.first, s.first + s.count), map = new Map(), back = []
    const loc = src.map((v) => { let n = map.get(v); if (n === undefined) { map.set(v, (n = back.length)); back.push(v) } return n })
    const pos = new Float32Array(back.length * 3), att = new Float32Array(back.length * 4)
    back.forEach((v, n) => { for (let c = 0; c < 3; c++) { pos[n * 3 + c] = (u16[v * 8 + c] / 65535) * 2; att[n * 4 + c] = i8[v * 16 + 8 + c] / 127 } att[n * 4 + 3] = i8[v * 16 + 12] })
    const w = err * 0.35 // a normal that is off by one unit counts as this much movement
    let [r] = MeshoptSimplifier.simplifyWithAttributes(loc, pos, 3, att, 4, [w, w, w, w * 4], null, 12, err, ['ErrorAbsolute'])
    if (r.length < 12) r = loc.slice(0, Math.min(12, loc.length))
    const g = r.map((v) => back[v])
    counts[k].push(g.length); out.push(g); at += g.length; sum[k + 1] += g.length
  }))
  const flat = new Uint32Array(at); let o = 0; for (const g of out) { flat.set(g, o); o += g.length }
  const enc = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(flat.buffer), at, 4)
  writeFileSync(new URL(`${name}.l.bin`, dir), enc); bytes += enc.length
  table[name] = { indices: at, counts } // same order as the structures' own ranges, one after another
}
writeFileSync(new URL('lod.json', dir), JSON.stringify({ errors: LEVELS, chunks: table }))
console.log(`triangles per level: ${sum.map((n) => (n / 3e6).toFixed(2) + 'M').join(', ')}; ${(bytes / 1e6).toFixed(2)} MB`)
