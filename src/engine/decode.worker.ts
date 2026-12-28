import { MeshoptDecoder } from 'meshoptimizer/decoder'

/** `light` is how many indices the lighter copies hold; they follow the full ones in the same buffer. */
export type DecodeJob = { ch: string; base: string; vertices: number; indices: number; light: number }
self.onmessage = async (e: MessageEvent<DecodeJob>) => {
  const { ch, base, vertices, indices, light } = e.data
  try {
    await MeshoptDecoder.ready
    const get = async (x: string) => { const r = await fetch(`${base}${ch}.${x}.bin`); if (!r.ok) throw new Error(`${ch}.${x} ${r.status}`); return new Uint8Array(await r.arrayBuffer()) }
    const [v, i, l] = await Promise.all([get('v'), get('i'), get('l')])
    const vb = new Uint8Array(vertices * 16), ib = new Uint8Array((indices + light) * 4)
    MeshoptDecoder.decodeVertexBuffer(vb, vertices, 16, v)
    MeshoptDecoder.decodeIndexBuffer(ib.subarray(0, indices * 4), indices, 4, i)
    MeshoptDecoder.decodeIndexBuffer(ib.subarray(indices * 4), light, 4, l)
    // repack to 12 bytes: u16 xyz + id, i8 normal + class. Four-component formats are native on D3D, three-component ones get converted on every draw
    const o = new Uint8Array(vertices * 12)
    for (let k = 0, a = 0, b = 0; k < vertices; k++, a += 16, b += 12) { for (let j = 0; j < 11; j++) o[b + j] = vb[a + j]!; o[b + 11] = vb[a + 12]! }
    ;(self as unknown as Worker).postMessage({ ch, vb: o.buffer, ib: ib.buffer }, [o.buffer, ib.buffer])
  } catch (err) { (self as unknown as Worker).postMessage({ ch, error: String(err) }) }
}
