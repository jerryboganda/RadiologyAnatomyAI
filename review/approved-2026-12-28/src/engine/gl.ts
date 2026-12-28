/** Small WebGL2 helpers shared by the atlas, scan and voxel engines. */
export type M4 = Float32Array
export type V3 = [number, number, number]

export function program(gl: WebGL2RenderingContext, vs: string, fs: string, defs = '') {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, `#version 300 es\n${defs}\nprecision highp float; precision highp int; precision highp sampler3D; precision highp usampler3D;\n${src}`)
    gl.compileShader(s)
    return s
  }
  const p = gl.createProgram()!
  const a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs)
  gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`shader: ${gl.getShaderInfoLog(a) || gl.getShaderInfoLog(b) || gl.getProgramInfoLog(p)}`)
  const u: Record<string, WebGLUniformLocation> = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < n; i++) { const x = gl.getActiveUniform(p, i)!; const k = x.name.replace('[0]', ''); u[k] = gl.getUniformLocation(p, x.name)! }
  return { p, u }
}
export type Program = ReturnType<typeof program>

export const mul = (a: M4, b: M4): M4 => {
  const o = new Float32Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!
  return o
}
/** Perspective with the optical centre shifted by (ox, oy) in NDC, so a target can sit in the free part of the canvas. */
export const perspective = (fov: number, asp: number, n: number, f: number, ox = 0, oy = 0): M4 => {
  const t = 1 / Math.tan(fov / 2)
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, -ox, -oy, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0])
}
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const lookAt = (e: V3, t: V3, up: V3): M4 => {
  const z = norm(sub(e, t)), x = norm(cross(up, z)), y = cross(z, x)
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1])
}
export const apply = (m: M4, p: V3): [number, number, number, number] => [0, 1, 2, 3].map((r) => m[r]! * p[0] + m[4 + r]! * p[1] + m[8 + r]! * p[2] + m[12 + r]!) as [number, number, number, number]

/** Fullscreen triangle vertex stage. */
export const FSQ = `out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`

export function tex(gl: WebGL2RenderingContext, filter: number, wrap = gl.CLAMP_TO_EDGE, target: number = gl.TEXTURE_2D) {
  const t = gl.createTexture()!
  gl.bindTexture(target, t)
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap)
  if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap)
  return t
}
