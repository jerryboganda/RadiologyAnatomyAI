/**
 * Atlas renderer. ~3,900 structures live in 11 merged buffers; everything that changes per structure
 * (visible, ghosted, highlighted, moved, tinted) is one texel, so peeling the whole body is a texture upload.
 * Screens talk to `AtlasView` only, so a wgpu build can replace this file without touching them.
 */
import { B, boundsOf, type Structure, type Sys } from '../lib/body'
import { clamp, run, Spring } from '../lib/motion'
import { isReduced, onTheme, settings, token } from '../lib/settings'
import type { DecodeJob } from './decode.worker'
import { add, apply, cross, FSQ, lookAt, mul, norm, perspective, program, sub, tex, type M4, type Program, type V3 } from './gl'

export type AtlasView = {
  /** 0 = skin on, 7 = skeleton only */
  peel: number
  systems: Record<string, boolean>
  region: string
  hidden: number[]
  isolate: number[]
  selected: number[]
  /** fade everything except the selection instead of removing it */
  xray: boolean
  mode: 'tissue' | 'action'
  attachments: number[]
  section: { axis: 'x' | 'y' | 'z'; at: number; flip: boolean } | null
  explode: number
  variants: boolean
  /** in x-ray, structures that stay solid in their own colours */
  solid: number[]
}
export const freshView = (): AtlasView => ({ peel: 2, systems: {}, region: 'all', hidden: [], isolate: [], selected: [], xray: false, mode: 'tissue', attachments: [], section: null, explode: 0, variants: false, solid: [] })

const TISSUE: Record<Sys, [number, number, number]> = {
  bone: [0.9, 0.85, 0.74], joint: [0.8, 0.84, 0.86], muscle: [0.62, 0.27, 0.225], fascia: [0.85, 0.82, 0.74], attachment: [0.8, 0.3, 0.25], artery: [0.8, 0.13, 0.12], vein: [0.2, 0.32, 0.62],
  heart: [0.68, 0.22, 0.2], lymph: [0.38, 0.62, 0.4], nerve: [0.93, 0.79, 0.35], brain: [0.86, 0.72, 0.68], sense: [0.88, 0.85, 0.8], respiratory: [0.85, 0.6, 0.58], digestive: [0.76, 0.48, 0.38], urinary: [0.62, 0.29, 0.24], genital: [0.79, 0.56, 0.5], endocrine: [0.81, 0.55, 0.33], skin: [0.85, 0.67, 0.55],
}
const NAMED: [RegExp, [number, number, number]][] = [
  [/lobe of (left|right) lung|^pleura/i, [0.86, 0.62, 0.62]], [/^trachea|bronchus|larynx|epiglottis/i, [0.85, 0.79, 0.74]], [/liver/i, [0.5, 0.2, 0.15]], [/gallbladder|bile duct/i, [0.42, 0.56, 0.26]], [/pancrea/i, [0.87, 0.69, 0.45]],
  [/stomach|duodenum/i, [0.83, 0.55, 0.47]], [/jejunum/i, [0.86, 0.6, 0.52]], [/colon|appendix/i, [0.74, 0.5, 0.4]], [/thyroid gland/i, [0.68, 0.28, 0.22]], [/suprarenal/i, [0.86, 0.68, 0.3]], [/cartilage|disc|meniscus|labrum/i, [0.72, 0.82, 0.86]], [/ligament|membrane|retinac|tendon|aponeur|tract$/i, [0.88, 0.86, 0.79]],
  [/prostate/i, [0.76, 0.5, 0.42]], [/bladder/i, [0.86, 0.7, 0.52]], [/ureter/i, [0.88, 0.76, 0.52]], [/omentum|fat pad/i, [0.9, 0.78, 0.46]], [/dura|falx|tentorium/i, [0.8, 0.8, 0.82]], [/ventricle$|aqueduct/i, [0.35, 0.58, 0.72]],
]
export const ACTIONS: { key: RegExp; label: string; token: string }[] = [
  { key: /^Flexion/, label: 'Flexion', token: '--c1' }, { key: /^Exten/, label: 'Extension', token: '--c2' }, { key: /^Abduct/, label: 'Abduction', token: '--c3' }, { key: /^Adduct/, label: 'Adduction', token: '--c4' }, { key: /rotat/i, label: 'Rotation', token: '--c5' },
]

// No `flat` varyings: on Windows they make ANGLE insert a geometry shader, which costs ~100 ms a frame here.
const VS = `layout(location=0) in vec4 aP; layout(location=1) in vec4 aN;
uniform mat4 uVP; uniform vec3 uLo; uniform sampler2D uS,uO,uT;
out vec3 vN,vW; out vec4 vS; out vec3 vC; out vec2 vI;
void main(){ uint aId=uint(aP.w*65535.+.5),aC=uint(aN.w*127.+.5); ivec2 t=ivec2(int(aId)&63,int(aId)>>6); vS=texelFetch(uS,t,0); vec4 o=texelFetch(uO,t,0); vC=texelFetch(uT,t,0).rgb;
 vI=vec2(float(aId),aC==2u?1.:0.); if(aC==1u) vC=mix(vC,vec3(.9,.87,.79),.82); else if(aC==2u) vC=vec3(.95,.93,.87); else if(aC==3u) vC=vec3(.93,.89,.83); else if(aC==4u) vC=mix(vC,vec3(.84,.48,.45),.7);
 vec3 w=aP.xyz*2.+uLo; w+=o.xyz; vW=w; vN=aN.xyz; gl_Position=uVP*vec4(w,1.); }`
const NOISE = `float h3(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`
const CUT = `
#if defined(FX)
 if(uClipOn>0.5 && dot(vec4(vW,1.),uClip)<0.) discard;
 float edge=0.; if(vS.r<.995){ float n=vn(vW*34.)*.86+vn(vW*88.)*.14; float d=vS.r*1.12-n; if(d<0.) discard; edge=1.-smoothstep(0.,.05,d); }
#endif
`
const FS = `in vec3 vN,vW; in vec4 vS; in vec3 vC; in vec2 vI; out vec4 o;
uniform vec3 uEye,uAccent,uSky; uniform float uFocus,uClipOn; uniform vec4 uClip; ${NOISE}
void main(){ ${CUT}
 vec3 N=normalize(vN); vec3 V=normalize(uEye-vW); if(dot(N,V)<0.) N=-N;
#if defined(FX)
 if(uClipOn>.5 && !gl_FrontFacing){ vec3 c=vC*vC*.92; c=mix(c,uAccent*uAccent,vS.b*.5); o=vec4(sqrt(c),1.-.98*vS.b); return; }
#endif
 vec3 b=vC*vC; float l=dot(b,vec3(.3,.6,.1)); b=mix(b,mix(vec3(l),b,.45)*.92,uFocus*(1.-vS.b));
 vec3 A=uAccent*uAccent; b=mix(b,A*.9,vS.b*.62); b*=1.+vS.a*.55;
 vec3 K=normalize(V+vec3(-.35*V.y-.2,.35*V.x,.75)); float k=dot(N,K)*.5+.5; k=k*k; float f=max(0.,N.z*.5+.5);
 vec3 c=b*(k*1.02+.05)*vec3(1.05,1.01,.96)+b*f*.2*uSky; c+=b*vec3(.1,.02,.01)*(1.-k);
 float r=pow(1.-max(0.,dot(N,V)),3.4); c+=r*(.13*uSky*(.4+b)+A*vS.b*.5);
 float s=pow(max(0.,dot(N,normalize(K+V))),42.); c+=s*mix(.075,.35,vI.y);
#if defined(FX)
 c=mix(c,vC*vC*1.5+.04,edge*.6);
#endif
 o=vec4(sqrt(clamp(c,0.,1.)),1.-.98*vS.b); }`
const FS_GHOST = `in vec3 vN,vW; in vec4 vS; in vec3 vC; in vec2 vI; out vec4 o; uniform vec3 uEye; uniform vec3 uInk; uniform float uClipOn; uniform vec4 uClip; ${NOISE}
void main(){ ${CUT} vec3 N=normalize(vN),V=normalize(uEye-vW); float r=pow(1.-abs(dot(N,V)),1.7),k=uInk.g>.5?2.1:1.; o=vec4(mix(vC,uInk,.45),clamp((.035+r*.34)*k*vS.g,0.,1.)); }`
const FS_BEHIND = `in vec3 vN,vW; in vec4 vS; in vec3 vC; in vec2 vI; out vec4 o; uniform vec3 uEye,uAccent; void main(){ float r=1.-abs(dot(normalize(vN),normalize(uEye-vW))); o=vec4(uAccent,(.05+r*.2)*vS.b); }`
const FS_ID = `in vec3 vN,vW; in vec4 vS; in vec3 vC; in vec2 vI; out vec4 o; uniform float uClipOn; uniform vec4 uClip; ${NOISE}
void main(){ if(uClipOn>.5 && dot(vec4(vW,1.),uClip)<0.) discard; if(vS.r<.5) discard; uint i=uint(vI.x+.5)+1u; o=vec4(float(i&255u)/255.,float(i>>8)/255.,gl_FragCoord.z,1.); }`
const FS_POST = `in vec2 uv; out vec4 o; uniform sampler2D uC,uD; uniform vec2 uPx; uniform vec2 uNF; uniform vec3 uA,uB,uAccent; uniform float uAO,uRad; uniform vec2 uFocusAt;
float Z(vec2 p){ float d=texture(uD,p).r; return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
void main(){ vec4 c=texture(uC,uv); float d=texture(uD,uv).r; vec2 q=(uv-uFocusAt)*vec2(1.,.8); vec3 bg=mix(uA,uB,smoothstep(.05,.85,length(q))); bg+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)/255.;
 if(d>=1.){ o=vec4(bg,1.); }
 else { float a=1.; if(uAO>.5){ float z=Z(uv),oc=0.; float R=uRad/z; for(int i=0;i<12;i++){ float t=float(i)*2.39996+.6; float rr=(i<5?.32:1.); vec2 p=uv+vec2(cos(t),sin(t))*R*rr*uPx*(.55+.45*fract(float(i)*.618)); float dz=z-Z(p); float rg=i<5?.012:.04; oc+=clamp(dz/rg,0.,1.)*(1.-smoothstep(rg*2.,rg*6.,dz)); } a=1.-oc/12.*.86; }
  vec3 k=c.rgb*mix(vec3(1.),vec3(a*.94+.06,a,a),1.); o=vec4(k,1.); }
 float m=0.; for(int i=0;i<8;i++){ float t=float(i)*.785398; m+=1.-texture(uC,uv+vec2(cos(t),sin(t))*uPx*1.6).a; } m/=8.; float self=1.-c.a; float e=smoothstep(.02,.4,m)*(1.-smoothstep(.55,.98,min(m,self))); o.rgb=mix(o.rgb,uAccent,e*.95); }`

type Chunk = { name: string; vao: WebGLVertexArrayObject; list: Structure[]; ready: boolean }
type Ranges = { first: number[]; count: number[] }
export type Pick = { id: number; x: number; y: number }
export type Insets = { l: number; t: number; r: number; b: number }

export class Atlas {
  readonly canvas = document.createElement('canvas')
  view = freshView()
  onPick?: (id: number, e: PointerEvent, long: boolean) => void
  onHover?: (id: number, x: number, y: number) => void
  onFrame?: () => void
  onProgress?: (done: number, total: number, error?: string) => void
  onLost?: () => void
  /** smoothed cost of the last frames, used by the quality governor and the diagnostics panel */
  ms = 0; fps = 0; tris = 0; scale = 1
  failed = ''
  private gl!: WebGL2RenderingContext
  private P: Record<string, Program> = {}
  private chunks = new Map<string, Chunk>()
  /** Shaders and buffers the driver has not touched yet. It compiles and copies on first use, which would otherwise land in the middle of a gesture. */
  private cold: (string | Chunk)[] = []
  private lo: V3 = [-0.75, -0.35, -0.02]
  private n = 0
  // per structure: current and target
  private vis!: Float32Array; private visT!: Float32Array; private gho!: Float32Array; private ghoT!: Float32Array; private sel!: Float32Array; private selT!: Float32Array; private hov!: Float32Array
  private off!: Float32Array; private offT!: Float32Array
  private s8!: Uint8Array; private c8!: Uint8Array
  private tS!: WebGLTexture; private tO!: WebGLTexture; private tT!: WebGLTexture
  private moving = true; private dirty = true; private hoverId = -1
  private fbo: { ms?: WebGLFramebuffer; out: WebGLFramebuffer; col: WebGLTexture; dep: WebGLTexture; w: number; h: number; rb: WebGLRenderbuffer[] } | null = null
  private pickFbo!: WebGLFramebuffer
  private mdraw: { multiDrawElementsWEBGL(m: number, c: Int32Array, co: number, t: number, o: Int32Array, oo: number, n: number): void } | null = null
  private stop?: () => void
  private host?: HTMLElement; private ro = new ResizeObserver(() => { this.size(); this.touch() })
  private w = 1; private h = 1
  // camera
  yaw = new Spring(0.32, 0.32, 210, 27); pitch = new Spring(0.05, 0.05, 210, 27); dist = new Spring(3.1, 3.1, 150, 23)
  tx = new Spring(0, 0, 150, 23); ty = new Spring(0, 0, 150, 23); tz = new Spring(0.9, 0.9, 150, 23)
  private ix = new Spring(0, 0, 220, 30); private iy = new Spring(0, 0, 220, 30); private focus = new Spring(0, 0, 160, 26); private clipAt = new Spring(0, 0, 260, 32)
  private insets: Insets = { l: 0, t: 0, r: 0, b: 0 }
  private spin = 0;
  private vp: M4 = new Float32Array(16); private eye: V3 = [0, -3, 1]
  private theme = { a: [0, 0, 0], b: [0, 0, 0], accent: [0.8, 0.9, 0.3], ink: [1, 1, 1], sky: [0.8, 0.9, 1] } as Record<string, V3>
  private slowFrames = 0; private fastFrames = 0; private lastMove = 0
  locked = false

  constructor() {
    this.canvas.className = 'atlas-canvas'
    this.canvas.tabIndex = 0
    this.canvas.setAttribute('role', 'application')
    this.canvas.setAttribute('aria-label', 'Interactive 3D body. Arrow keys turn it, plus and minus zoom, Enter selects what is in the centre.')
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
    if (!gl) { this.failed = 'This browser has no WebGL 2, so the 3D body cannot be drawn.'; return }
    this.gl = gl
    this.init()
    this.input()
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.stop?.(); this.stop = undefined; this.onLost?.() })
    this.canvas.addEventListener('webglcontextrestored', () => { this.fbo = null; this.chunks.clear(); this.init(); void this.load() })
    onTheme(() => { this.readTheme(); this.touch() })
  }

  private init() {
    const gl = this.gl
    this.mdraw = gl.getExtension('WEBGL_multi_draw')
    this.P = {
      solid: program(gl, VS, FS), fx: program(gl, VS, FS, '#define FX'), ghost: program(gl, VS, FS_GHOST, '#define FX'), behind: program(gl, VS, FS_BEHIND), id: program(gl, VS, FS_ID), post: program(gl, FSQ, FS_POST),
    }
    this.cold = ['fx', 'ghost', 'behind', 'id']
    this.n = B.length
    const n = 4096
    const keep = !!this.vis
    if (!keep) {
      this.vis = new Float32Array(n); this.visT = new Float32Array(n); this.gho = new Float32Array(n); this.ghoT = new Float32Array(n); this.sel = new Float32Array(n); this.selT = new Float32Array(n); this.hov = new Float32Array(n)
      this.off = new Float32Array(n * 4); this.offT = new Float32Array(n * 4); this.s8 = new Uint8Array(n * 4); this.c8 = new Uint8Array(n * 4)
    }
    const mk = (fmt: number, f: number, t: number, d: ArrayBufferView) => { const x = tex(gl, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, fmt, 64, 64, 0, f, t, d); return x }
    this.tS = mk(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.s8); this.tO = mk(gl.RGBA32F, gl.RGBA, gl.FLOAT, this.off); this.tT = mk(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.c8)
    const pt = tex(gl, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const pd = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, pd); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 1, 1)
    this.pickFbo = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pt, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, pd)
    this.readTheme(); this.paint(); this.set(this.view, true)
  }

  private readTheme() {
    this.theme = { a: token('--stage-a'), b: token('--stage-b'), accent: token('--fluor'), ink: token('--ink'), sky: [0.78, 0.88, 1.05] }
  }

  /** Base colour per structure, nudged a little so neighbours stay apart. */
  private paint() {
    const act = ACTIONS.map((a) => ({ ...a, rgb: token(a.token) }))
    for (const s of B) {
      let c = TISSUE[s.sys]
      if (s.sys !== 'artery' && s.sys !== 'vein' && s.sys !== 'nerve' && s.sys !== 'muscle' && s.sys !== 'attachment') for (const [r, v] of NAMED) if (r.test(s.name)) { c = v; break }
      if (s.sys === 'muscle' && /tendon|tract|ligament|linea|tarsus|arch|ring/i.test(s.name)) c = [0.88, 0.86, 0.79]
      if (s.sys === 'nerve' && /eyeball|sclera|cornea|vitreous/i.test(s.name)) c = [0.93, 0.92, 0.89]
      if (s.sys === 'nerve' && /iris|retina|\blens\b|zonular/i.test(s.name)) c = [0.42, 0.34, 0.27]
      if (s.sys === 'attachment') c = s.kind.startsWith('o') ? [0.86, 0.26, 0.22] : [0.25, 0.45, 0.88]
      if (/pulmonary (artery|trunk)|artery of (left|right) lung|bifurcation of pulmonary/i.test(s.name)) c = [0.28, 0.4, 0.68]
      if (/pulmonary vein|vein of (left|right) lung/i.test(s.name)) c = [0.76, 0.2, 0.18]
      if (this.view.mode === 'action' && s.sys === 'muscle') { const a = act.find((x) => s.actions.some((m) => x.key.test(m))); c = a ? a.rgb : [0.55, 0.55, 0.57] }
      const r = ((Math.imul(s.i + 7, 2654435761) >>> 0) / 4294967296 - 0.5) * (s.sys === 'muscle' ? 0.3 : s.sys === 'brain' ? 0.16 : 0.05)
      const q = this.view.mode === 'action' && s.sys === 'muscle' ? 0.3 : 1
      for (let k = 0; k < 3; k++) this.c8[s.i * 4 + k] = clamp(c[k]! * (1 + r * q * (k === 0 ? 0.8 : 1.15))) * 255
    }
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.tT)
    this.gl.texSubImage2D(this.gl.TEXTURE_2D, 0, 0, 0, 64, 64, this.gl.RGBA, this.gl.UNSIGNED_BYTE, this.c8)
  }

  /** Stream the geometry. Useful layers first, so there is something to turn after the first chunk. */
  async load() {
    if (this.failed) return
    const man = await fetch('/data/body/manifest.json').then((r) => { if (!r.ok) throw new Error(`3D model: ${r.status}`); return r.json() as Promise<{ lo: V3; chunks: Record<string, { vertices: number; indices: number }> }> })
    this.lo = man.lo
    const order = ['muscle', 'bone', 'organ', 'vessel', 'joint', 'nerve', 'skin', 'brain', 'fascia', 'lymph', 'attach'].filter((c) => man.chunks[c])
    let done = 0
    const jobs = order.map((ch) => ({ ch, base: new URL('/data/body/', location.href).href, ...man.chunks[ch]! }) satisfies DecodeJob)
    const pool = Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 1))
    await new Promise<void>((resolve, reject) => {
      for (let i = 0; i < pool; i++) {
        const w = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
        const next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else w.terminate() }
        w.onmessage = (e: MessageEvent<{ ch: string; vb: ArrayBuffer; ib: ArrayBuffer; error?: string }>) => {
          if (e.data.error) { this.onProgress?.(done, order.length, e.data.error); w.terminate(); reject(new Error(e.data.error)); return }
          this.upload(e.data.ch, e.data.vb, e.data.ib); done++; this.onProgress?.(done, order.length)
          if (done === order.length) { w.terminate(); resolve() } else next()
        }
        w.onerror = (e) => reject(new Error(e.message))
        next()
      }
    })
  }

  private upload(name: string, vb: ArrayBuffer, ib: ArrayBuffer) {
    const gl = this.gl, vao = gl.createVertexArray()!
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, vb, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ib, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.UNSIGNED_SHORT, true, 12, 0)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 12, 8)
    gl.bindVertexArray(null)
    const c: Chunk = { name, vao, list: B.filter((s) => s.ch === name).sort((a, b) => a.first - b.first), ready: true }
    this.chunks.set(name, c); this.cold.push(c)
    this.touch()
  }

  attach(host: HTMLElement) { this.host = host; host.prepend(this.canvas); this.ro.disconnect(); this.ro.observe(host); this.size(); this.touch() }
  private size() { const r = this.host?.getBoundingClientRect(); if (!r || !r.width) return; const first = this.w <= 1, turned = this.w / this.h > 1 !== r.width / r.height > 1; this.w = r.width; this.h = r.height; this.fit(); this.aim(); if (first) { this.ix.jump(this.ix.to); this.iy.jump(this.iy.to) } if (first || turned) this.frame(...this.last) }
  private fit() { const d = Math.min(devicePixelRatio || 1, 2) * this.scale, W = Math.max(1, Math.round(this.w * d)), H = Math.max(1, Math.round(this.h * d)); if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H } }
  setInsets(i: Partial<Insets>) { Object.assign(this.insets, i); this.aim(); this.touch() }
  private aim() { const { l, r, t, b } = this.insets; this.ix.to = (l - r) / Math.max(1, this.w); this.iy.to = (b - t) / Math.max(1, this.h) }

  touch() { this.dirty = true; if (!this.stop && !this.failed) this.stop = run((dt, now) => this.tick(dt, now)) }

  /** Resolve the view into per-structure targets; the frame loop animates towards them. */
  set(v: AtlasView, instant = false) {
    const repaint = v.mode !== this.view.mode
    this.view = v
    if (repaint) this.paint()
    const iso = v.isolate.length ? new Set(v.isolate) : null, hid = new Set(v.hidden), sel = new Set(v.selected), att = new Set(v.attachments), keep = new Set(v.solid)
    const cx = 0, box = iso ? boundsOf(iso) : null
    for (const s of B) {
      let vis = s.peel + 0.14 > v.peel ? 1 : 0, g = 0 // whole or gone; the dissolve plays out in time
      if (s.band === 7) vis = 1
      if (s.sys === 'attachment') vis = att.has(s.i) ? 1 : 0
      else {
        if (v.systems[s.sys] === false) vis = 0
        if (v.region !== 'all' && s.reg !== v.region) vis = 0
        if (s.variant && !v.variants) vis = 0
        if (iso) { if (iso.has(s.i)) vis = 1; else if (v.xray && s.sys === 'bone') { g = 0.55; vis = 1 } else vis = 0 }
        if (hid.has(s.i)) vis = 0
        // a selected structure is always worth seeing, even when its layer has been peeled away
        if (sel.has(s.i) && !hid.has(s.i)) vis = 1
      }
      if (v.xray && !iso && !sel.has(s.i) && !keep.has(s.i) && vis > 0) g = s.sys === 'bone' ? 0.7 : s.sys === 'skin' ? 0.5 : 0.22
      this.visT[s.i] = vis; this.ghoT[s.i] = g; this.selT[s.i] = sel.has(s.i) ? 1 : 0
      const e = v.explode, k = s.i * 4
      const c0 = box ? [(box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2] : [cx, 0, s.c[2]]
      const peelOut = s.band < 7 && !sel.has(s.i) ? (1 - vis) * 0.035 : 0
      const dx = s.c[0] - c0[0]!, dy = s.c[1] - c0[1]!, dz = s.c[2] - c0[2]!, len = Math.hypot(dx, dy, dz) || 1
      this.offT[k] = dx * e * 0.9 + (dx / len) * peelOut; this.offT[k + 1] = dy * e * 1.5 + (dy / len) * peelOut; this.offT[k + 2] = dz * e * 0.9
    }
    this.focus.to = sel.size && !v.xray ? 0.55 : 0
    if (v.section) this.clipAt.to = v.section.at
    if (instant || isReduced()) { this.vis.set(this.visT); this.gho.set(this.ghoT); this.sel.set(this.selT); this.off.set(this.offT) }
    this.moving = true
    this.touch()
  }

  /** kept so a view framed before the canvas had a size, or before a rotation, can be framed again */
  private last: [number[], { yaw?: number; pitch?: number; pad?: number; min?: number; instant?: boolean }] = [[], {}]
  /** Everything needed for the camera to look at a set of structures from a sensible side. */
  frame(ids: number[], opt: { yaw?: number; pitch?: number; pad?: number; min?: number; instant?: boolean } = {}) {
    this.last = [ids, opt]
    const b = ids.length ? boundsOf(ids) : ([-0.42, -0.2, 0, 0.42, 0.2, 1.76] as Structure['bb'])
    const c: V3 = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2]
    const fw = Math.max(0.3, 1 - (this.insets.l + this.insets.r) / this.w), fh = Math.max(0.3, 1 - (this.insets.t + this.insets.b) / this.h)
    const m = opt.min ?? 0, hx = Math.max(m, Math.hypot(b[3] - b[0], b[4] - b[1]) / 2), hz = Math.max(m, (b[5] - b[2]) / 2), t = Math.tan(FOV / 2) // `min` keeps enough of the body around a tiny structure to place it
    const d = Math.max(hz / (t * fh), hx / (t * fw * (this.w / this.h))) * (opt.pad ?? 1.45) + hx * 0.6
    if (opt.yaw !== undefined) this.yaw.to = near(this.yaw.x, opt.yaw)
    else if (ids.length) { const y = c[1] > 0.035 && Math.abs(c[0]) < 0.16 ? Math.PI : 0; const side = clamp(c[0] / 0.2, -1, 1) * 0.7; this.yaw.to = near(this.yaw.x, y === 0 ? side : Math.PI - side) }
    this.pitch.to = opt.pitch ?? (ids.length ? 0.12 : 0.04)
    this.dist.to = clamp(d, 0.09, 13); this.tx.to = c[0]; this.ty.to = c[1]; this.tz.to = c[2]; this.spin = 0
    if (opt.instant) for (const s of this.cam()) s.jump(s.to)
    this.touch()
  }
  turn(yaw: number, pitch = 0.04) { this.yaw.to = near(this.yaw.x, yaw); this.pitch.to = pitch; this.spin = 0; this.touch() }
  zoom(k: number) { this.dist.to = clamp(this.dist.to * k, 0.09, 5); this.touch() }
  setSpin(v: number) { this.spin = isReduced() ? 0 : v; this.touch() }
  private cam() { return [this.yaw, this.pitch, this.dist, this.tx, this.ty, this.tz] }

  /** Screen position of a structure's centre, for labels. */
  project(id: number) {
    const s = B[id]!, k = id * 4, q = apply(this.vp, [s.c[0] + this.off[k]!, s.c[1] + this.off[k + 1]!, s.c[2] + this.off[k + 2]!])
    return { x: (q[0] / q[3] * 0.5 + 0.5) * this.w, y: (0.5 - q[1] / q[3] * 0.5) * this.h, on: q[3] > 0 && Math.abs(q[0]) < q[3] && Math.abs(q[1]) < q[3] }
  }

  private tick(dt: number, now: number) {
    if (!this.canvas.isConnected || document.hidden) { this.stop = undefined; return false }
    let live = this.dirty
    this.dirty = false
    if (this.spin && !this.locked) { this.yaw.to += this.spin * dt; live = true }
    for (const s of [...this.cam(), this.ix, this.iy, this.focus, this.clipAt]) if (s.step(dt)) live = true
    if (this.moving) {
      let more = false
      const a = 1 - Math.exp(-dt * 11), f = 1 - Math.exp(-dt * 13)
      const go = (x: Float32Array, t: Float32Array, k: number, eps: number) => { for (let i = 0; i < this.n * (x.length > 4096 ? 4 : 1); i++) { const d = t[i]! - x[i]!; if (d !== 0) { if (Math.abs(d) < eps) x[i] = t[i]!; else { x[i]! += d * k; more = true } } } }
      go(this.vis, this.visT, a, 0.006); go(this.gho, this.ghoT, f, 0.006); go(this.sel, this.selT, f, 0.01); go(this.off, this.offT, a, 1e-5)
      this.moving = more; live = true
    }
    if (!live) { if (this.scale < 1 && now - this.lastMove > 160) { this.scale = 1; this.fit(); this.draw(); return true } if (now - this.lastMove > 400) { this.stop = undefined; return false } return true }
    this.lastMove = now
    this.govern(dt)
    this.draw()
    this.onFrame?.()
    return true
  }

  /** Drop resolution, then ambient occlusion, only while frames are late; go back to full detail at rest. */
  private govern(dt: number) {
    const ms = dt * 1000
    this.ms += (ms - this.ms) * 0.08; this.fps = 1000 / Math.max(1, this.ms)
    if (settings.detail === 'high') { if (this.scale !== 1) { this.scale = 1; this.fit() } return }
    if (settings.detail === 'low') { if (this.scale !== 0.7) { this.scale = 0.7; this.fit() } return }
    if (ms > 19.5) { this.slowFrames++; this.fastFrames = 0 } else { this.fastFrames++; this.slowFrames = Math.max(0, this.slowFrames - 1) }
    if (this.slowFrames > 7 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale - 0.15); this.slowFrames = 0; this.fit() }
  }

  private target(W: number, H: number) {
    const gl = this.gl
    if (this.fbo?.w === W && this.fbo.h === H) return this.fbo
    if (this.fbo) { const f = this.fbo; gl.deleteTexture(f.col); gl.deleteTexture(f.dep); gl.deleteFramebuffer(f.out); if (f.ms) gl.deleteFramebuffer(f.ms); f.rb.forEach((r) => gl.deleteRenderbuffer(r)) }
    const col = tex(gl, gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const dep = tex(gl, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, W, H, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
    const out = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, out)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep, 0)
    const samples = settings.detail === 'low' ? 0 : Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number), rb: WebGLRenderbuffer[] = []
    let ms: WebGLFramebuffer | undefined
    if (samples) {
      ms = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, ms)
      for (const [att, fmt] of [[gl.COLOR_ATTACHMENT0, gl.RGBA8], [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24]] as const) { const r = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, att, gl.RENDERBUFFER, r); rb.push(r) }
    }
    return (this.fbo = { ms, out, col, dep, w: W, h: H, rb })
  }

  private camera(pick?: { x: number; y: number }) {
    const cp = Math.cos(this.pitch.x), d = this.dist.x, t: V3 = [this.tx.x, this.ty.x, this.tz.x]
    this.eye = add(t, [Math.sin(this.yaw.x) * cp, -Math.cos(this.yaw.x) * cp, Math.sin(this.pitch.x)], d)
    const n = Math.max(0.008, d - 1.6), f = d + 1.9
    let P = perspective(FOV, this.w / this.h, n, f, this.ix.x, this.iy.x)
    if (pick) { const sx = this.w, sy = this.h, nx = (pick.x / this.w) * 2 - 1, ny = 1 - (pick.y / this.h) * 2; P = mul(new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, -nx * sx, -ny * sy, 0, 1]), P) }
    const m = mul(P, lookAt(this.eye, t, [0, 0, 1]))
    return { m, n, f }
  }

  /** Visible index ranges of one chunk for one pass, merged and frustum culled. */
  private ranges(c: Chunk, m: M4, want: (i: number) => boolean): Ranges {
    const first: number[] = [], count: number[] = []
    let end = -1
    const pl: number[][] = []
    for (let r = 0; r < 3; r++) for (const s of [1, -1]) pl.push([m[3]! + s * m[r]!, m[7]! + s * m[4 + r]!, m[11]! + s * m[8 + r]!, m[15]! + s * m[12 + r]!])
    outer: for (const s of c.list) {
      const i = s.i
      if (this.vis[i]! < 0.004 || !want(i)) continue
      const k = i * 4, b = s.bb, o = this.off
      for (const p of pl) if (p[0]! * ((p[0]! > 0 ? b[3] : b[0]) + o[k]!) + p[1]! * ((p[1]! > 0 ? b[4] : b[1]) + o[k + 1]!) + p[2]! * ((p[2]! > 0 ? b[5] : b[2]) + o[k + 2]!) + p[3]! < 0) continue outer
      if (s.first === end) count[count.length - 1]! += s.count
      else { first.push(s.first); count.push(s.count) }
      end = s.first + s.count
    }
    return { first, count }
  }
  private emit(c: Chunk, r: Ranges) {
    const gl = this.gl
    if (!r.first.length) return
    for (const n of r.count) this.tris += n / 3
    gl.bindVertexArray(c.vao)
    if (this.mdraw && r.first.length > 1) this.mdraw.multiDrawElementsWEBGL(gl.TRIANGLES, new Int32Array(r.count), 0, gl.UNSIGNED_INT, new Int32Array(r.first.map((x) => x * 4)), 0, r.first.length)
    else for (let i = 0; i < r.first.length; i++) gl.drawElements(gl.TRIANGLES, r.count[i]!, gl.UNSIGNED_INT, r.first[i]! * 4)
  }

  private use(p: Program, m: M4) {
    const gl = this.gl, u = p.u, v = this.view.section
    gl.useProgram(p.p)
    gl.uniformMatrix4fv(u.uVP!, false, m); gl.uniform3fv(u.uLo!, this.lo)
    gl.uniform1i(u.uS!, 0); gl.uniform1i(u.uO!, 1); gl.uniform1i(u.uT!, 2)
    if (u.uEye) gl.uniform3fv(u.uEye, this.eye)
    if (u.uAccent) gl.uniform3fv(u.uAccent, this.theme.accent!)
    if (u.uSky) gl.uniform3fv(u.uSky, this.theme.sky!)
    if (u.uInk) gl.uniform3fv(u.uInk, this.theme.ink!)
    if (u.uFocus) gl.uniform1f(u.uFocus, this.focus.x)
    if (u.uClipOn) {
      gl.uniform1f(u.uClipOn, v ? 1 : 0)
      if (v && u.uClip) { const s = v.flip ? -1 : 1; const n = v.axis === 'x' ? [s, 0, 0] : v.axis === 'y' ? [0, s, 0] : [0, 0, s]; gl.uniform4f(u.uClip, n[0]!, n[1]!, n[2]!, -s * this.clipAt.x) }
    }
  }
  private state() {
    const gl = this.gl
    for (let i = 0; i < this.n; i++) { const k = i * 4; this.s8[k] = this.vis[i]! * 255; this.s8[k + 1] = this.gho[i]! * 255; this.s8[k + 2] = this.sel[i]! * 255; this.s8[k + 3] = this.hov[i]! * 255 }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tS); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, this.s8)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tO); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 64, gl.RGBA, gl.FLOAT, this.off)
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tT)
    gl.activeTexture(gl.TEXTURE0)
  }

  /** Draw one unused shader or buffer with every write masked off, so its first real use is instant. */
  private warm(m: M4) {
    const gl = this.gl, x = this.cold.shift()!, c = typeof x === 'string' ? this.chunks.values().next().value! : x, id = x === 'id'
    const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
    if (id) gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo)
    this.use(this.P[typeof x === 'string' ? x : 'fx']!, m)
    gl.colorMask(false, false, false, false); gl.depthMask(false)
    gl.bindVertexArray(c.vao); gl.drawElements(gl.TRIANGLES, 3, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null)
    gl.colorMask(true, true, true, true); gl.depthMask(true)
    if (id) gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    this.touch()
  }

  draw() {
    const gl = this.gl, W = this.canvas.width, H = this.canvas.height
    if (gl.isContextLost() || W < 2) return
    const t = this.target(W, H), { m, n, f } = this.camera()
    this.vp = m; this.tris = 0
    this.state()
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.ms ?? t.out); gl.viewport(0, 0, W, H)
    gl.clearColor(...this.theme.a!, 1); gl.clearDepth(1); gl.depthMask(true); gl.colorMask(true, true, true, true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE)
    const cl = [...this.chunks.values()], sec = !!this.view.section
    // the opaque skin hides everything else, so nothing under it is worth drawing
    const covered = !sec && this.view.peel < 0.02 && this.view.region === 'all' && !this.view.xray && !this.view.isolate.length && this.view.systems.skin !== false && !this.view.selected.length && !this.moving && this.chunks.has('skin')
    const solid = (i: number) => this.gho[i]! < 0.01 && (sec ? false : this.vis[i]! > 0.995), fx = (i: number) => this.gho[i]! < 0.01 && (sec || this.vis[i]! <= 0.995), gh = (i: number) => this.gho[i]! >= 0.01
    this.use(this.P.solid!, m); for (const c of cl) if (!covered || c.name === 'skin' || c.name === 'nerve') this.emit(c, this.ranges(c, m, solid))
    this.use(this.P.fx!, m); if (!covered) for (const c of cl) this.emit(c, this.ranges(c, m, fx))
    if (this.sel.some((x) => x > 0.02)) {
      this.use(this.P.behind!, m); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthFunc(gl.GREATER); gl.depthMask(false)
      for (const c of cl) this.emit(c, this.ranges(c, m, (i) => this.sel[i]! > 0.02))
      gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND)
    }
    if (this.gho.some((x) => x >= 0.01)) {
      this.use(this.P.ghost!, m)
      const rs = cl.map((c) => [c, this.ranges(c, m, gh)] as const)
      gl.colorMask(false, false, false, false); for (const [c, r] of rs) this.emit(c, r)
      gl.colorMask(true, true, true, true); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthFunc(gl.LEQUAL)
      for (const [c, r] of rs) this.emit(c, r)
      gl.disable(gl.BLEND); gl.depthFunc(gl.LESS)
    }
    if (this.cold.length && cl.length) this.warm(m)
    gl.bindVertexArray(null)
    if (t.ms) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.out); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST) }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.DEPTH_TEST)
    const p = this.P.post!, u = p.u
    gl.useProgram(p.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.col); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t.dep)
    gl.uniform1i(u.uC!, 0); gl.uniform1i(u.uD!, 1); gl.uniform2f(u.uPx!, 1 / W, 1 / H); gl.uniform2f(u.uNF!, n, f); gl.uniform3fv(u.uA!, this.theme.a!); gl.uniform3fv(u.uB!, this.theme.b!); gl.uniform3fv(u.uAccent!, this.theme.accent!)
    gl.uniform1f(u.uAO!, settings.detail === 'low' || this.scale < 0.6 ? 0 : 1); gl.uniform1f(u.uRad!, 0.011 * H / Math.tan(FOV / 2)); gl.uniform2f(u.uFocusAt!, 0.5 + this.ix.x / 2, 0.56 + this.iy.x / 2)
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0)
  }

  /** Structure under a canvas point, or -1. */
  pick(x: number, y: number): number {
    const gl = this.gl
    if (!this.chunks.size || gl.isContextLost()) return -1
    const { m } = this.camera({ x, y })
    this.state()
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo); gl.viewport(0, 0, 1, 1); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND)
    this.use(this.P.id!, m)
    for (const c of this.chunks.values()) this.emit(c, this.ranges(c, m, (i) => this.vis[i]! > 0.5 && this.gho[i]! < 0.01))
    const o = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, o)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null)
    return o[0]! + o[1]! * 256 - 1
  }
  hover(id: number) { if (id === this.hoverId) return; if (this.hoverId >= 0) this.hov[this.hoverId] = 0; this.hoverId = id; if (id >= 0) this.hov[id] = 1; this.touch() }

  private input() {
    const c = this.canvas, pts = new Map<number, { x: number; y: number }>()
    let down: { x: number; y: number; t: number; moved: boolean; id: number } | null = null, pinch = 0, long = 0, hoverT = 0
    const at = (e: PointerEvent | WheelEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    const pan = (dx: number, dy: number) => {
      const k = (this.dist.x * Math.tan(FOV / 2) * 2) / this.h, f = norm(sub([this.tx.x, this.ty.x, this.tz.x], this.eye)), r = norm(cross(f, [0, 0, 1])), u = cross(r, f)
      for (const [s, i] of [[this.tx, 0], [this.ty, 1], [this.tz, 2]] as const) { s.to = clamp(s.to - r[i] * dx * k + u[i] * dy * k, [-0.8, -0.4, -0.05][i], [0.8, 0.4, 1.8][i]); s.x += (s.to - s.x) * 0.7 }
    }
    c.addEventListener('pointerdown', (e) => {
      if (this.locked) return
      c.setPointerCapture(e.pointerId); const p = at(e); pts.set(e.pointerId, p); this.spin = 0
      if (pts.size === 1) { down = { ...p, t: performance.now(), moved: false, id: e.button }; clearTimeout(long); long = window.setTimeout(() => { if (down && !down.moved) { const i = this.pick(down.x, down.y); if (i >= 0) { this.onPick?.(i, e, true); down = null } } }, 480) }
      else { clearTimeout(long); if (down) down.moved = true; const [a, b] = [...pts.values()]; pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y) }
    })
    c.addEventListener('pointermove', (e) => {
      const p = at(e), o = pts.get(e.pointerId)
      if (!o) { // hovering
        if (e.pointerType !== 'mouse' || this.locked || !this.onHover) return
        const now = performance.now(); if (now - hoverT < 55 || this.moving) return
        hoverT = now; const i = this.pick(p.x, p.y); this.hover(i); this.onHover(i, p.x, p.y); return
      }
      const dx = p.x - o.x, dy = p.y - o.y
      if (down && !down.moved && Math.hypot(p.x - down.x, p.y - down.y) > (e.pointerType === 'mouse' ? 4 : 9)) { down.moved = true; clearTimeout(long); c.classList.add('grab'); this.onHover?.(-1, 0, 0); this.hover(-1) }
      if (pts.size === 2) {
        pts.set(e.pointerId, p); const [a, b] = [...pts.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y)
        if (pinch) { this.dist.to = clamp(this.dist.to * (pinch / d), 0.09, 5); this.dist.x += (this.dist.to - this.dist.x) * 0.6 } pinch = d; pan(dx / 2, dy / 2); this.touch(); return
      }
      if (!down?.moved) return
      pts.set(e.pointerId, p)
      if (down.id === 2 || down.id === 1 || e.shiftKey) pan(dx, dy)
      else { const k = 0.0062 * clamp(this.dist.x / 1.2, 0.45, 1); this.yaw.to -= dx * k; this.pitch.to = clamp(this.pitch.to + dy * k, -1.45, 1.45); this.yaw.x += (this.yaw.to - this.yaw.x) * 0.55; this.pitch.x += (this.pitch.to - this.pitch.x) * 0.55 }
      this.touch()
    })
    const up = (e: PointerEvent) => {
      clearTimeout(long); c.classList.remove('grab')
      const had = pts.delete(e.pointerId)
      if (had && down && !down.moved && pts.size === 0 && e.type === 'pointerup' && down.id === 0) this.onPick?.(this.pick(down.x, down.y), e, false)
      if (!pts.size) down = null
      pinch = 0
    }
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up)
    c.addEventListener('pointerleave', () => { this.hover(-1); this.onHover?.(-1, 0, 0) })
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    c.addEventListener('wheel', (e) => {
      if (this.locked) return
      e.preventDefault(); this.spin = 0
      const k = Math.exp(clamp(e.deltaY, -240, 240) * (e.ctrlKey ? 0.008 : 0.0011)), was = this.dist.to
      this.dist.to = clamp(this.dist.to * k, 0.09, 5)
      if (k < 1) { const p = at(e), z = 1 - this.dist.to / was; pan(-(p.x - this.w * (0.5 + this.ix.x / 2)) * z, -(p.y - this.h * (0.5 - this.iy.x / 2)) * z) }
      this.touch()
    }, { passive: false })
    c.addEventListener('keydown', (e) => {
      if (this.locked) return
      const s = 0.22; let hit = true
      if (e.shiftKey && e.key.startsWith('Arrow')) pan(e.key === 'ArrowLeft' ? 40 : e.key === 'ArrowRight' ? -40 : 0, e.key === 'ArrowUp' ? 40 : e.key === 'ArrowDown' ? -40 : 0)
      else if (e.key === 'ArrowLeft') this.yaw.to -= s; else if (e.key === 'ArrowRight') this.yaw.to += s
      else if (e.key === 'ArrowUp') this.pitch.to = clamp(this.pitch.to + s, -1.45, 1.45); else if (e.key === 'ArrowDown') this.pitch.to = clamp(this.pitch.to - s, -1.45, 1.45)
      else if (e.key === '+' || e.key === '=') this.zoom(0.82); else if (e.key === '-') this.zoom(1.22)
      else if (e.key === 'Enter') { const i = this.pick(this.w * (0.5 + this.ix.x / 2), this.h * (0.5 - this.iy.x / 2)); if (i >= 0) this.onPick?.(i, e as unknown as PointerEvent, false) }
      else hit = false
      if (hit) { e.preventDefault(); this.spin = 0; this.touch() }
    })
  }
}
const FOV = 0.5
/** Equivalent angle closest to where we already are, so the camera never spins the long way. */
const near = (from: number, to: number) => { const T = Math.PI * 2; return to + Math.round((from - to) / T) * T }

let one: Atlas | undefined
export const atlas = () => (one ??= new Atlas())
export const atlasExists = () => !!one
