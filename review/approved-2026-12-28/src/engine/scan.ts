/**
 * Scan viewer: one WebGL 2 canvas holding up to three linked planes and a ray-cast 3D pane.
 * Volumes are RAS (x grows to the patient's right... see `flip`), 8-bit, with an 8-bit label volume beside them.
 */
import { clamp, run, Spring } from '../lib/motion'
import { onTheme, settings, token } from '../lib/settings'
import { FSQ, program, tex, type Program, type V3 } from './gl'

export type ScanLabel = { l: number; n: string; c: V3; bb: [V3, V3]; ml: number; r: number }
export type ScanMeta = { id: string; mod: 'CT' | 'MR'; dim: V3; zoom: V3; labels: ScanLabel[]; kx?: number[]; ky?: number[] }
export type Plane = 'axial' | 'coronal' | 'sagittal'
export type Pane = Plane | 'volume'
export type Tool = 'browse' | 'window' | 'pan' | 'measure'
export type Tap = { vox: V3; label: number; plane: Plane }
type Rect = { p: Pane; x: number; y: number; w: number; h: number }
/** Which voxel axis runs across, down and through each plane. Across is flipped so the patient's right is on the image's left. */
export const AX: Record<Plane, { u: 0 | 1; v: 1 | 2; w: 0 | 1 | 2; marks: [string, string, string, string] }> = {
  axial: { u: 0, v: 1, w: 2, marks: ['A', 'P', 'R', 'L'] }, coronal: { u: 0, v: 2, w: 1, marks: ['S', 'I', 'R', 'L'] }, sagittal: { u: 1, v: 2, w: 0, marks: ['S', 'I', 'A', 'P'] },
}

const DEC = `uniform float uCT;
float dec(float v){ float x=v*255.; if(uCT<.5) return x; return x<45.?mix(-1024.,-200.,x/45.):x<205.?mix(-200.,300.,(x-45.)/160.):x<245.?mix(300.,1500.,(x-205.)/40.):mix(1500.,3000.,(x-245.)/10.); }`
const FS_SLICE = `in vec2 uv; out vec4 o; ${DEC}
uniform sampler3D uV,uV2; uniform usampler3D uL; uniform sampler2D uPal; uniform vec3 uDim; uniform vec3 uO,uU,uW; uniform vec2 uWin; uniform int uSel,uHov,uAx,uTwo; uniform float uAll,uSwipe,uPxv; uniform vec3 uAccent,uBg;
float samp(vec3 p){ // Catmull-Rom in the plane, linear through it
 int a=uAx==0?1:0,b=uAx==2?1:2; vec2 q=vec2(p[a],p[b]); vec2 c=floor(q-.5)+.5,f=q-c; vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f); vec2 w12=w1+w2,t0=c-1.,t3=c+2.,t12=c+w2/w12; float s=0.,ws=0.;
 vec2 T[3]; T[0]=t0; T[1]=t12; T[2]=t3; vec2 K[3]; K[0]=w0; K[1]=w12; K[2]=w3; bool two=uTwo==1&&uv.x>uSwipe;
 for(int i=0;i<3;i++)for(int j=0;j<3;j++){ if(i!=1&&j!=1) continue; float w=K[i].x*K[j].y; vec3 r=p; r[a]=T[i].x; r[b]=T[j].y; r/=uDim; s+=w*(two?texture(uV2,r).r:texture(uV,r).r); ws+=w; } return clamp(s/ws,0.,1.); }
void main(){ vec3 p=uO+uU*uv.x+uW*uv.y; if(any(lessThan(p,vec3(0.)))||any(greaterThan(p,uDim))){ o=vec4(uBg,1.); return; }
 float h=dec(samp(p)); float g=clamp((h-(uWin.x-uWin.y*.5))/uWin.y,0.,1.); vec3 c=vec3(g);
 int a=uAx==0?1:0,b=uAx==2?1:2; vec2 q=vec2(p[a],p[b])-.5; ivec2 ci=ivec2(floor(q+.5)); vec2 f=q-vec2(ci); vec2 K[3]; K[0]=.5*(.5-f)*(.5-f); K[1]=.75-f*f; K[2]=.5*(.5+f)*(.5+f);
 int L[9]; float W[9]; ivec3 base=ivec3(floor(p)); ivec3 mx=ivec3(uDim)-1; float ws=0.,wh=0.;
 for(int i=0;i<9;i++){ ivec3 r=base; r[a]=ci.x+i%3-1; r[b]=ci.y+i/3-1; r=clamp(r,ivec3(0),mx); int l=int(texelFetch(uL,r,0).r); L[i]=l; W[i]=K[i%3].x*K[i/3].y; if(l==uSel) ws+=W[i]; if(l==uHov) wh+=W[i]; }
 if(uAll>.001){ float t1=0.,t2=0.; int l1=0; for(int i=0;i<9;i++){ float s=0.; bool dup=false; for(int j=0;j<9;j++) if(L[j]==L[i]){ if(j<i) dup=true; s+=W[j]; } if(dup) continue; if(s>t1){ t2=t1; t1=s; l1=L[i]; } else if(s>t2) t2=s; } vec4 k=texelFetch(uPal,ivec2(l1,0),0); float e=1.-smoothstep(0.,1.5*uPxv,t1-t2); if(l1>0) c=mix(c,k.rgb*(.25+.95*g),k.a*uAll*.42); c=mix(c,k.a>0.?k.rgb:vec3(.8),e*uAll*.5*step(.01,t2)*max(k.a,.35)); }
 if(uHov>0&&uHov!=uSel){ c=mix(c,vec3(1.),smoothstep(.5-uPxv,.5+uPxv,wh)*.13); c=mix(c,vec3(1.),(1.-smoothstep(.6*uPxv,1.5*uPxv,abs(wh-.5)))*.75); }
 if(uSel>0){ c=mix(c,uAccent*(.3+.9*g),smoothstep(.5-uPxv,.5+uPxv,ws)*.3); c=mix(c,uAccent,1.-smoothstep(.9*uPxv,1.9*uPxv,abs(ws-.5))); }
 if(uTwo==1&&abs(uv.x-uSwipe)<fwidth(uv.x)*1.) c=uAccent;
 o=vec4(c,1.); }`
const FS_RAY = `in vec2 uv; out vec4 o; ${DEC}
uniform sampler3D uV,uM; uniform usampler3D uL; uniform sampler2D uPal; uniform vec3 uDim,uZoom,uEye,uR,uU2,uF,uAccent,uBg,uBg2; uniform vec2 uAsp,uWin; uniform int uMode,uSteps; uniform float uCut,uCutOn,uIso;
float h1(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){ vec3 S=uDim*uZoom,rd=normalize(uF+uR*(uv.x*2.-1.)*uAsp.x+uU2*(uv.y*2.-1.)*uAsp.y),ro=uEye; vec3 lo=-S*.5,hi=S*.5; if(uCutOn>.5) hi.z=lo.z+uCut*uZoom.z;
 vec3 bg=mix(uBg2,uBg,smoothstep(0.,.9,length(uv-.5))); vec3 iv=1./rd,a=(lo-ro)*iv,b=(hi-ro)*iv,mn=min(a,b),mxx=max(a,b); float t0=max(max(mn.x,mn.y),mn.z),t1=min(min(mxx.x,mxx.y),mxx.z); if(t1<=max(t0,0.)){ o=vec4(bg,1.); return; } t0=max(t0,0.);
 bool top=uCutOn>.5&&mn.z>=t0-.001&&rd.z<0.; if(top){ vec3 p=(ro+rd*(t0+.01)+S*.5)/S; float v=dec(texture(uV,p).r); if(uCT>.5?v>-320.:v>14.){ float g=clamp((v-(uWin.x-uWin.y*.5))/uWin.y,0.,1.); vec3 c=vec3(g); float m=texture(uM,p).g; c=mix(c,uAccent*(.3+.9*g),smoothstep(.45,.55,m)*.45); o=vec4(c,1.); return; } }
 float dt=(t1-t0)/float(uSteps); dt=max(dt,min(uZoom.x,uZoom.z)*.7); float t=t0+dt*h1(gl_FragCoord.xy); vec3 acc=vec3(0.); float al=0.; vec3 e=1./uDim; vec3 key=normalize(-uF+uU2*.7-uR*.35);
 for(int i=0;i<420;i++){ if(t>t1||al>.97) break; vec3 p=(ro+rd*t+S*.5)/S; float hit=0.; vec3 col=vec3(1.); vec3 n; vec2 m=texture(uM,p).rg;
  if(uMode==0){ if(m.r>.5||m.g>.5){ bool sel=m.g>.5; vec3 g=vec3(sel?texture(uM,p+vec3(e.x*1.6,0,0)).g-texture(uM,p-vec3(e.x*1.6,0,0)).g:texture(uM,p+vec3(e.x*1.6,0,0)).r-texture(uM,p-vec3(e.x*1.6,0,0)).r,sel?texture(uM,p+vec3(0,e.y*1.6,0)).g-texture(uM,p-vec3(0,e.y*1.6,0)).g:texture(uM,p+vec3(0,e.y*1.6,0)).r-texture(uM,p-vec3(0,e.y*1.6,0)).r,sel?texture(uM,p+vec3(0,0,e.z*1.6)).g-texture(uM,p-vec3(0,0,e.z*1.6)).g:texture(uM,p+vec3(0,0,e.z*1.6)).r-texture(uM,p-vec3(0,0,e.z*1.6)).r); n=-normalize(g+1e-5); int l=0; vec4 pc=vec4(0.); for(int k=0;k<14&&pc.a<.5;k++){ vec3 j=k<5?vec3(0.):vec3((k%3)-1,((k/3)%3)-1,(k%2)*2-1)*1.4; l=int(texelFetch(uL,clamp(ivec3((p-n*e*(float(k%5)*.9+.3)+j*e)*uDim),ivec3(0),ivec3(uDim)-1),0).r); pc=texelFetch(uPal,ivec2(l,0),0); } col=sel?uAccent:texelFetch(uPal,ivec2(l,0),0).rgb; hit=1.; } }
  else { float v=dec(texture(uV,p).r); float s=smoothstep(uIso-40.,uIso+40.,v); if(uCT<.5) s=smoothstep(uIso-8.,uIso+8.,v); if(m.g>.5){ col=uAccent; s=1.; } else col=uCT>.5?mix(vec3(.78,.36,.3),vec3(.95,.9,.8),smoothstep(260.,520.,v)):vec3(.84,.78,.74); if(s>.02){ vec3 g=vec3(texture(uV,p+vec3(e.x,0,0)).r-texture(uV,p-vec3(e.x,0,0)).r,texture(uV,p+vec3(0,e.y,0)).r-texture(uV,p-vec3(0,e.y,0)).r,texture(uV,p+vec3(0,0,e.z)).r-texture(uV,p-vec3(0,0,e.z)).r); n=-normalize(g+1e-5); hit=s*.6; } }
  if(hit>0.){ if(dot(n,rd)>0.) n=-n; float k=dot(n,key)*.5+.5; float r=pow(1.-max(0.,dot(n,-rd)),3.); vec3 c=col*col*(k*k*1.1+.07)+r*.1*vec3(.7,.85,1.); c+=pow(max(0.,dot(n,normalize(key-rd))),30.)*.09; float w=hit*(1.-al); acc+=sqrt(clamp(c,0.,1.))*w; al+=w; }
  t+=dt; }
 o=vec4(acc+bg*(1.-al),1.); }`
const FS_BLIT = `in vec2 uv; out vec4 o; uniform sampler2D uT; void main(){ o=vec4(texture(uT,uv).rgb,1.); }`

async function gunzip(url: string, on: (n: number) => void, signal: AbortSignal) {
  const r = await fetch(url, { signal })
  if (!r.ok || !r.body) throw new Error(`Scan data: ${r.status}`)
  let n = 0
  const count = new TransformStream<Uint8Array, Uint8Array>({ transform(c, q) { n += c.length; on(n); q.enqueue(c) } })
  return new Uint8Array(await new Response(r.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer())
}
export type ScanData = { meta: ScanMeta; vol: Uint8Array; lab: Uint8Array; vol2?: Uint8Array }
const cache = new Map<string, ScanData>()
export async function loadScan(id: string, on: (f: number) => void, signal: AbortSignal): Promise<ScanData> {
  const c = cache.get(id)
  if (c) { on(1); return c }
  const meta = await fetch(`/data/scans/${id}/scan.json`, { signal }).then((r) => { if (!r.ok) throw new Error(`Scan ${id}: ${r.status}`); return r.json() as Promise<ScanMeta> })
  const files = ['vol.bin', 'lab.bin', ...(id.startsWith('brain') || id === 'case-glioma' ? ['vol2.bin'] : [])]
  const sizes = await Promise.all(files.map((f) => fetch(`/data/scans/${id}/${f}`, { method: 'HEAD', signal }).then((r) => +(r.headers.get('content-length') ?? 1))))
  const got = files.map(() => 0), total = sizes.reduce((a, b) => a + b, 0)
  const [vol, lab, vol2] = await Promise.all(files.map((f, i) => gunzip(`/data/scans/${id}/${f}`, (n) => { got[i] = n; on(Math.min(0.98, got.reduce((a, b) => a + b, 0) / total)) }, signal)))
  const d = { meta, vol: vol!, lab: lab!, vol2 }
  if (cache.size > 2) cache.delete(cache.keys().next().value!)
  cache.set(id, d); on(1)
  return d
}

export type Pin = { l: number; x: number; y: number; side: -1 | 1; ty: number; text: string }
export class ScanEngine {
  readonly canvas = document.createElement('canvas')
  readonly over = document.createElement('canvas')
  failed = ''
  data?: ScanData
  cur: V3 = [0, 0, 0]
  win = { c: 40, w: 400 }
  sel = 0; hov = 0
  hidden = new Set<number>()
  colours = 0
  names: 'off' | 'selected' | 'all' = 'selected'
  cross = true
  tool: Tool = 'browse'
  layout: Pane | 'quad' = 'quad'
  volMode: 'organs' | 'tissue' = 'organs'
  cut = false
  swipe = 1
  lock = false
  marks: { plane: Plane; at: number; a: [number, number]; b: [number, number] }[] = []
  spots: { vox: V3; ok?: boolean }[] = []
  onCursor?: () => void; onTap?: (t: Tap) => void; onHover?: (l: number, x: number, y: number) => void; onWindow?: () => void; onMarks?: () => void
  title: (l: number) => string = (l) => String(l)
  colour: (l: number) => V3 = () => [0.6, 0.6, 0.6]
  private gl!: WebGL2RenderingContext; private g2!: CanvasRenderingContext2D
  private P: Record<'slice' | 'ray' | 'blit', Program> = {} as never
  private tV?: WebGLTexture; private tL?: WebGLTexture; private tM?: WebGLTexture; private tV2?: WebGLTexture; private tPal?: WebGLTexture
  private maskKey = ''
  private host?: HTMLElement; private ro = new ResizeObserver(() => { this.size() })
  private w = 1; private h = 1; private dpr = 1
  private dirty = false; private stop?: () => void
  private all = new Spring(0, 0, 220, 30)
  private z = { axial: 1, coronal: 1, sagittal: 1 }; private pan: Record<Plane, [number, number]> = { axial: [0, 0], coronal: [0, 0], sagittal: [0, 0] }
  private yaw = new Spring(0.5, 0.5, 200, 27); private pit = new Spring(0.18, 0.18, 200, 27); private vz = new Spring(1, 1, 180, 26)
  private jump = [new Spring(0, 0, 300, 34), new Spring(0, 0, 300, 34), new Spring(0, 0, 300, 34)]; private jumping = false
  private rayFbo?: { f: WebGLFramebuffer; t: WebGLTexture; w: number; h: number }
  private accent: V3 = [0.8, 0.95, 0.3]; private bg: V3 = [0.03, 0.03, 0.04]; private pins = new Map<string, Pin[]>()
  private busyRay = 0
  private off: () => void

  constructor() {
    this.canvas.className = 'scan-canvas'; this.over.className = 'scan-over'
    this.canvas.tabIndex = 0; this.canvas.setAttribute('role', 'application'); this.canvas.setAttribute('aria-label', 'Scan viewer. Arrow up and down move through slices.')
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' })
    this.g2 = this.over.getContext('2d')!
    this.off = onTheme(() => { this.accent = token('--fluor'); this.bg = token('--film'); this.touch() })
    if (!gl) { this.failed = 'This browser has no WebGL 2, so scans cannot be drawn.'; return }
    this.gl = gl
    this.P = { slice: program(gl, FSQ, FS_SLICE), ray: program(gl, FSQ, FS_RAY), blit: program(gl, FSQ, FS_BLIT) }
    this.accent = token('--fluor'); this.bg = token('--film')
    this.input()
  }
  attach(h: HTMLElement) { this.host = h; h.prepend(this.canvas, this.over); this.ro.observe(h); this.size() }
  destroy() { this.ro.disconnect(); this.off(); this.stop?.(); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.remove(); this.over.remove() }
  private size() { const r = this.host?.getBoundingClientRect(); if (!r?.width) return; this.w = r.width; this.h = r.height; this.dpr = Math.min(devicePixelRatio || 1, 2); for (const c of [this.canvas, this.over]) { c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr) } this.touch() }

  use(d: ScanData) {
    const gl = this.gl, [X, Y, Z] = d.meta.dim
    this.data = d
    for (const t of [this.tV, this.tL, this.tV2, this.tM, this.tPal]) if (t) gl.deleteTexture(t)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    const up = (f: number, lin: boolean, b: Uint8Array) => { const t = tex(gl, lin ? gl.LINEAR : gl.NEAREST, gl.CLAMP_TO_EDGE, gl.TEXTURE_3D); gl.texImage3D(gl.TEXTURE_3D, 0, f, X, Y, Z, 0, lin ? gl.RED : gl.RED_INTEGER, gl.UNSIGNED_BYTE, b); return t }
    this.tV = up(gl.R8, true, d.vol); this.tL = up(gl.R8UI, false, d.lab); this.tV2 = d.vol2 ? up(gl.R8, true, d.vol2) : undefined
    this.tM = tex(gl, gl.LINEAR, gl.CLAMP_TO_EDGE, gl.TEXTURE_3D); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, 1, 1, 1, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array(2)); this.maskKey = ''
    this.cur = [X / 2, Y / 2, Z / 2].map(Math.floor) as V3; this.win = d.meta.mod === 'CT' ? { c: 40, w: 400 } : { c: 118, w: 236 }
    this.sel = this.hov = 0; this.hidden.clear(); this.marks = []; this.spots = []; this.swipe = 1
    this.reset(); this.palette(); this.touch()
  }
  palette() {
    const gl = this.gl, p = new Uint8Array(1024)
    for (const l of this.data?.meta.labels ?? []) { const c = this.colour(l.l); p.set([c[0] * 255, c[1] * 255, c[2] * 255, this.hidden.has(l.l) ? 0 : 255], l.l * 4) }
    if (this.tPal) gl.deleteTexture(this.tPal)
    this.tPal = tex(gl, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, p); this.maskKey = ''
  }
  reset() { for (const p of ['axial', 'coronal', 'sagittal'] as const) { this.z[p] = 1; this.pan[p] = [0, 0] } this.vz.to = 1; this.yaw.to = 0.5; this.pit.to = 0.18; this.touch() }
  touch() { this.dirty = true; this.pins.clear(); if (!this.stop && !this.failed) this.stop = run((dt) => this.tick(dt)) }
  labelAt(p: V3) { const d = this.data; if (!d) return 0; const [X, Y, Z] = d.meta.dim, x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]); return x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? 0 : d.lab[x + X * (y + Y * z)]! }
  valueAt(p: V3) { const d = this.data; if (!d) return 0; const [X, Y] = d.meta.dim, v = d.vol[Math.floor(p[0]) + X * (Math.floor(p[1]) + Y * Math.floor(p[2]))] ?? 0; if (d.meta.mod === 'MR') return v; const kx = d.meta.kx!, ky = d.meta.ky!; for (let i = 1; i < ky.length; i++) if (v <= ky[i]!) return Math.round(kx[i - 1]! + ((v - ky[i - 1]!) / (ky[i]! - ky[i - 1]!)) * (kx[i]! - kx[i - 1]!)); return 3000 }
  /** Glide the crosshair to a voxel. */
  go(p: V3, instant = false) { const d = this.data?.meta.dim; if (!d) return; const q = p.map((v, i) => clamp(v, 0, d[i]! - 1)) as V3; if (instant) { this.cur = q; this.jumping = false } else { this.jump.forEach((s, i) => { s.jump(this.cur[i]!); s.to = q[i]! }); this.jumping = true } this.touch(); this.onCursor?.() }
  goLabel(l: number) { const x = this.data?.meta.labels.find((k) => k.l === l); if (x) { this.sel = l; this.hidden.delete(l); this.palette(); this.go(x.c); if (Math.max(...x.bb[1].map((v, i) => v - x.bb[0][i]!)) < 26) for (const p of ['axial', 'coronal', 'sagittal'] as const) { this.z[p] = Math.max(this.z[p], 1.9); this.centre(p, x.c) } } }
  private centre(p: Plane, c: V3) { const r = this.rects().find((q) => q.p === p) ?? { x: 0, y: 0, w: this.w, h: this.h, p }, k = this.fit(p, r), s = this.toScreen(p, r, c, [0, 0]); this.pan[p] = [r.x + r.w / 2 - s[0], r.y + r.h / 2 - s[1]]; void k }
  slice(p: Plane, dz: number) { const w = AX[p].w, d = this.data; if (!d || this.lock) return; this.jumping = false; this.cur[w] = clamp(Math.floor(this.cur[w]) + dz, 0, d.meta.dim[w] - 1); this.touch(); this.onCursor?.() }
  setSlice(p: Plane, v: number) { this.jumping = false; this.cur[AX[p].w] = v; this.touch(); this.onCursor?.() }
  zoomBy(k: number) { for (const p of ['axial', 'coronal', 'sagittal'] as const) this.z[p] = clamp(this.z[p] * k, 0.6, 12); this.vz.to = clamp(this.vz.to * k, 0.4, 5); this.touch() }
  setColours(v: number) { this.all.to = v; this.touch() }

  rects(): Rect[] {
    const { w, h } = this, g = 2
    if (this.layout !== 'quad') return [{ p: this.layout, x: 0, y: 0, w, h }]
    if (w < 640) { const hh = (h - g) / 2, ww = (w - g) / 2; return [{ p: 'axial', x: 0, y: 0, w, h: hh }, { p: 'coronal', x: 0, y: hh + g, w: ww, h: hh }, { p: 'sagittal', x: ww + g, y: hh + g, w: ww, h: hh }] }
    const a = Math.round(w * 0.56), b = w - a - g, t = Math.round((h - 2 * g) / 3)
    if (w / h > 1.25) return [{ p: 'axial', x: 0, y: 0, w: a, h }, { p: 'coronal', x: a + g, y: 0, w: b, h: t }, { p: 'sagittal', x: a + g, y: t + g, w: b, h: t }, { p: 'volume', x: a + g, y: 2 * (t + g), w: b, h: h - 2 * (t + g) }]
    const hw = (w - g) / 2, hh = (h - g) / 2
    return [{ p: 'axial', x: 0, y: 0, w: hw, h: hh }, { p: 'coronal', x: hw + g, y: 0, w: hw, h: hh }, { p: 'sagittal', x: 0, y: hh + g, w: hw, h: hh }, { p: 'volume', x: hw + g, y: hh + g, w: hw, h: hh }]
  }
  /** CSS pixels per millimetre. */
  private fit(p: Plane, r: { w: number; h: number }) { const m = this.data!.meta, a = AX[p]; return Math.min((r.w * 0.96) / (m.dim[a.u] * m.zoom[a.u]), (r.h * 0.96) / (m.dim[a.v] * m.zoom[a.v])) * this.z[p] }
  private toScreen(p: Plane, r: { x: number; y: number; w: number; h: number }, v: V3, pan = this.pan[p]): [number, number] { const m = this.data!.meta, a = AX[p], k = this.fit(p, r); return [r.x + r.w / 2 + pan[0] + (m.dim[a.u] / 2 - v[a.u]) * m.zoom[a.u] * k, r.y + r.h / 2 + pan[1] + (m.dim[a.v] / 2 - v[a.v]) * m.zoom[a.v] * k] }
  private toVox(p: Plane, r: Rect, x: number, y: number): V3 { const m = this.data!.meta, a = AX[p], k = this.fit(p, r), o = [...this.cur] as V3; o[a.u] = m.dim[a.u] / 2 - (x - r.x - r.w / 2 - this.pan[p][0]) / (m.zoom[a.u] * k); o[a.v] = m.dim[a.v] / 2 - (y - r.y - r.h / 2 - this.pan[p][1]) / (m.zoom[a.v] * k); return o }

  private tick(dt: number) {
    if (!this.canvas.isConnected) { this.stop = undefined; return false }
    let live = this.dirty; this.dirty = false
    for (const s of [this.all, this.yaw, this.pit, this.vz]) if (s.step(dt)) { live = true; if (s !== this.all) this.busyRay = 6 }
    if (this.jumping) { let m = false; this.jump.forEach((s, i) => { if (s.step(dt)) m = true; this.cur[i] = s.x }); this.jumping = m; live = true; this.pins.clear(); this.onCursor?.() }
    if (!live) { if (this.busyRay > 0) { if (--this.busyRay === 0) this.draw(true) ; return true } this.stop = undefined; return false }
    this.draw(false); return true
  }

  /** Any-visible and selected masks for the 3D pane, rebuilt only when what is shown changes. */
  private mask() {
    const d = this.data!, key = `${d.meta.id}|${this.sel}|${[...this.hidden].join()}`
    if (key === this.maskKey) return
    this.maskKey = key
    const gl = this.gl, [X, Y, Z] = d.meta.dim, n = d.lab.length, step = n > 9e6 ? 2 : 1, x2 = Math.floor(X / step), y2 = Math.floor(Y / step), z2 = Math.floor(Z / step), o = new Uint8Array(x2 * y2 * z2 * 2), vis = new Uint8Array(256)
    for (const l of d.meta.labels) vis[l.l] = this.hidden.has(l.l) ? 0 : 255
    let k = 0
    for (let z = 0; z < z2; z++) for (let y = 0; y < y2; y++) { let i = X * (y * step + Y * z * step); for (let x = 0; x < x2; x++, i += step, k += 2) { const l = d.lab[i]!; if (l) { o[k] = vis[l]!; if (l === this.sel) o[k + 1] = 255 } } }
    gl.bindTexture(gl.TEXTURE_3D, this.tM!); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, x2, y2, z2, 0, gl.RG, gl.UNSIGNED_BYTE, o)
  }
  private bind(u: Record<string, WebGLUniformLocation>, list: [string, number, WebGLTexture | undefined][]) { const gl = this.gl; list.forEach(([n, target, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(target, t ?? null); if (u[n]) gl.uniform1i(u[n]!, i) }) }

  private draw(final: boolean) {
    const gl = this.gl, d = this.data
    if (gl.isContextLost()) return
    const W = this.canvas.width, H = this.canvas.height, q = this.dpr
    gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(...this.bg, 1); gl.clear(gl.COLOR_BUFFER_BIT)
    if (!d) return
    const m = d.meta
    for (const r of this.rects()) {
      const vx = Math.round(r.x * q), vy = Math.round(H - (r.y + r.h) * q), vw = Math.round(r.w * q), vh = Math.round(r.h * q)
      if (r.p !== 'volume') {
        const { p, u } = this.P.slice, a = AX[r.p], tl = this.toVox(r.p, r, r.x, r.y + r.h), br = this.toVox(r.p, r, r.x + r.w, r.y)
        gl.viewport(vx, vy, vw, vh); gl.useProgram(p)
        this.bind(u, [['uV', gl.TEXTURE_3D, this.tV], ['uL', gl.TEXTURE_3D, this.tL], ['uPal', gl.TEXTURE_2D, this.tPal], ['uV2', gl.TEXTURE_3D, this.tV2 ?? this.tV]])
        const o = [...tl] as V3; o[a.w] = this.cur[a.w] + 0.5; const du: V3 = [0, 0, 0], dv: V3 = [0, 0, 0]; du[a.u] = br[a.u] - tl[a.u]; dv[a.v] = br[a.v] - tl[a.v]
        gl.uniform3fv(u.uDim!, m.dim); gl.uniform3fv(u.uO!, o); gl.uniform3fv(u.uU!, du); gl.uniform3fv(u.uW!, dv); gl.uniform2f(u.uWin!, this.win.c, Math.max(1, this.win.w)); gl.uniform1i(u.uSel!, this.sel || -1); gl.uniform1i(u.uHov!, this.hov || -1); gl.uniform1i(u.uAx!, a.w); gl.uniform1f(u.uAll!, this.all.x)
        gl.uniform1i(u.uTwo!, this.tV2 && this.swipe < 1 ? 1 : 0); gl.uniform1f(u.uSwipe!, this.swipe); gl.uniform1f(u.uPxv!, clamp(Math.abs(du[a.u]) / vw, 0.02, 0.2)); gl.uniform3fv(u.uAccent!, this.accent); gl.uniform3fv(u.uBg!, this.bg); gl.uniform1f(u.uCT!, m.mod === 'CT' ? 1 : 0)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      } else {
        this.mask()
        const k = settings.detail === 'high' ? 0.75 : final ? 0.72 : 0.42, rw = Math.max(8, Math.round(vw * k)), rh = Math.max(8, Math.round(vh * k))
        if (!this.rayFbo || this.rayFbo.w !== rw || this.rayFbo.h !== rh) { if (this.rayFbo) { gl.deleteTexture(this.rayFbo.t); gl.deleteFramebuffer(this.rayFbo.f) } const t = tex(gl, gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, rw, rh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); this.rayFbo = { f, t, w: rw, h: rh } }
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rayFbo.f); gl.viewport(0, 0, rw, rh)
        const { p, u } = this.P.ray; gl.useProgram(p)
        this.bind(u, [['uV', gl.TEXTURE_3D, this.tV], ['uL', gl.TEXTURE_3D, this.tL], ['uPal', gl.TEXTURE_2D, this.tPal], ['uM', gl.TEXTURE_3D, this.tM]])
        const S = m.dim.map((v, i) => v * m.zoom[i]!), R = Math.hypot(...S) / 2, cy = Math.cos(this.yaw.x), sy = Math.sin(this.yaw.x), cp = Math.cos(this.pit.x), sp = Math.sin(this.pit.x), dist = (R * 1.72) / this.vz.x
        // front view: camera at +y (anterior) looking back; x is mirrored so the patient's right is on the left
        const f: V3 = [-sy * cp, -cy * cp, -sp], right: V3 = [-cy, sy, 0], upv: V3 = [-sy * sp, -cy * sp, cp]
        gl.uniform3fv(u.uDim!, m.dim); gl.uniform3fv(u.uZoom!, m.zoom); gl.uniform3f(u.uEye!, -f[0] * dist, -f[1] * dist, -f[2] * dist); gl.uniform3fv(u.uF!, f); gl.uniform3fv(u.uR!, right); gl.uniform3fv(u.uU2!, upv)
        const t = 0.44, as = r.w / r.h; gl.uniform2f(u.uAsp!, as > 1 ? t * as : t, as > 1 ? t : t / as); gl.uniform2f(u.uWin!, this.win.c, this.win.w); gl.uniform1i(u.uMode!, this.volMode === 'organs' ? 0 : 1); gl.uniform1i(u.uSteps!, final ? 380 : 200)
        gl.uniform1f(u.uCutOn!, this.cut ? 1 : 0); gl.uniform1f(u.uCut!, this.cur[2] + 0.5); gl.uniform1f(u.uIso!, m.mod === 'CT' ? 210 : 62); gl.uniform1f(u.uCT!, m.mod === 'CT' ? 1 : 0); gl.uniform3fv(u.uAccent!, this.accent); gl.uniform3fv(u.uBg!, this.bg); gl.uniform3fv(u.uBg2!, this.bg.map((x) => x + 0.05) as V3)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(vx, vy, vw, vh); gl.useProgram(this.P.blit.p); this.bind(this.P.blit.u, [['uT', gl.TEXTURE_2D, this.rayFbo.t]]); gl.drawArrays(gl.TRIANGLES, 0, 3)
        if (!final) this.busyRay = Math.max(this.busyRay, 5)
      }
    }
    this.drawOver()
  }

  /** Labels on one slice with a leader to the margin, spread so they never overlap. */
  private pinsFor(r: Rect): Pin[] {
    const p = r.p as Plane, key = `${p}${Math.floor(this.cur[AX[p].w])}|${r.w}x${r.h}|${this.names}|${this.sel}|${this.z[p]}|${this.pan[p]}`
    const hit = this.pins.get(key)
    if (hit) return hit
    const d = this.data!, [X, Y] = d.meta.dim, a = AX[p], N: number[] = Array(256).fill(0), U = Array(256).fill(0) as number[], V = Array(256).fill(0) as number[], s = Math.floor(this.cur[a.w])
    const nu = d.meta.dim[a.u], nv = d.meta.dim[a.v], at = (u: number, v: number) => { const q = [0, 0, 0]; q[a.u] = u; q[a.v] = v; q[a.w] = s; return d.lab[q[0]! + X * (q[1]! + Y * q[2]!)]! }
    for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const l = at(u, v); if (l) { N[l]!++; U[l]! += u; V[l]! += v } }
    const out: Pin[] = []
    const lim = Math.floor((r.h - 70) / 19) * 2
    const want = d.meta.labels.filter((l) => N[l.l]! > (this.names === 'all' ? 14 : 0) && !this.hidden.has(l.l) && (this.names === 'all' || l.l === this.sel)).sort((x, y) => (y.l === this.sel ? 1e9 : N[y.l]!) - (x.l === this.sel ? 1e9 : N[x.l]!)).slice(0, r.w < 420 ? Math.min(lim, 8) : Math.min(lim, 34))
    for (const l of want) {
      // the centroid may fall outside a curved structure; walk to the nearest voxel that is really in it
      const cu = U[l.l]! / N[l.l]!, cv = V[l.l]! / N[l.l]!; let bu = cu, bv = cv, bd = Infinity
      if (at(Math.round(cu), Math.round(cv)) !== l.l) for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) if (at(u, v) === l.l) { const e = (u - cu) ** 2 + (v - cv) ** 2; if (e < bd) { bd = e; bu = u; bv = v } }
      const q = [0, 0, 0] as V3; q[a.u] = bu + 0.5; q[a.v] = bv + 0.5; q[a.w] = s; const [x, y] = this.toScreen(p, r, q)
      if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue
      out.push({ l: l.l, x, y, side: x < r.x + r.w / 2 + this.pan[p][0] ? -1 : 1, ty: y, text: this.title(l.l) })
    }
    const room = Math.max(1, Math.floor((r.h - 62) / 19))
    for (const side of [-1, 1] as const) { const all = out.filter((o) => o.side === side), g = all.slice(0, room).sort((m, n) => m.y - n.y), top = r.y + 30, bot = r.y + r.h - 34; for (const o of all.slice(room)) out.splice(out.indexOf(o), 1); for (let k = 0; k < g.length; k++) g[k]!.ty = Math.max(k ? g[k - 1]!.ty + 19 : top, g[k]!.y); let max = bot; for (let k = g.length - 1; k >= 0; k--) { g[k]!.ty = Math.min(g[k]!.ty, max); max = g[k]!.ty - 19 } }
    if (this.pins.size > 12) this.pins.clear()
    this.pins.set(key, out)
    return out
  }

  private drawOver() {
    const g = this.g2, q = this.dpr, m = this.data!.meta, css = (c: V3, a = 1) => `rgba(${c.map((v) => Math.round(v * 255)).join()},${a})`
    g.setTransform(q, 0, 0, q, 0, 0); g.clearRect(0, 0, this.w, this.h); g.textBaseline = 'middle'
    const font = getComputedStyle(document.body).fontFamily
    for (const r of this.rects()) {
      g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip()
      if (r.p !== 'volume') {
        const p = r.p, a = AX[p], [cx, cy] = this.toScreen(p, r, [this.cur[0] + 0.5, this.cur[1] + 0.5, this.cur[2] + 0.5]), k = this.fit(p, r)
        if (this.cross) { g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1; g.beginPath(); for (const [x0, y0, x1, y1] of [[r.x, cy, cx - 9, cy], [cx + 9, cy, r.x + r.w, cy], [cx, r.y, cx, cy - 9], [cx, cy + 9, cx, r.y + r.h]] as const) { g.moveTo(Math.round(x0) + 0.5, Math.round(y0) + 0.5); g.lineTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5) } g.stroke() }
        g.fillStyle = 'rgba(255,255,255,.62)'; g.font = `600 11px ${font}`; g.textAlign = 'center'; g.fillText(a.marks[0], r.x + r.w / 2, r.y + 13); g.fillText(a.marks[1], r.x + r.w / 2, r.y + r.h - 12); g.fillText(a.marks[2], r.x + 12, r.y + r.h / 2); g.fillText(a.marks[3], r.x + r.w - 12, r.y + r.h / 2)
        const mm = [10, 20, 50, 100].find((x) => x * k > 46) ?? 100; g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1.5; g.beginPath(); const sx = r.x + r.w - 16 - mm * k, sy = r.y + r.h - 14; g.moveTo(sx, sy - 3); g.lineTo(sx, sy); g.lineTo(sx + mm * k, sy); g.lineTo(sx + mm * k, sy - 3); g.stroke(); g.textAlign = 'right'; g.fillText(`${mm / 10} cm`, sx - 6, sy - 2)
        if (this.names !== 'off') {
          g.font = `560 12px ${font}`
          for (const n of this.pinsFor(r)) {
            const on = n.l === this.sel, tw = g.measureText(n.text).width, tx = n.side < 0 ? r.x + 26 : r.x + r.w - 26 - tw, ex = n.side < 0 ? tx + tw + 9 : tx - 9
            g.strokeStyle = on ? css(this.accent, 0.95) : 'rgba(255,255,255,.42)'; g.lineWidth = on ? 1.5 : 1; g.beginPath(); g.moveTo(ex, n.ty); g.lineTo(ex + n.side * -10, n.ty); g.lineTo(n.x, n.y); g.stroke()
            g.beginPath(); g.arc(n.x, n.y, on ? 3.4 : 2.2, 0, 7); g.fillStyle = on ? css(this.accent) : '#fff'; g.fill()
            g.fillStyle = on ? css(this.accent) : 'rgba(8,11,17,.74)'; g.beginPath(); g.roundRect(tx - 7, n.ty - 9, tw + 14, 18, 6); g.fill(); g.fillStyle = on ? '#10160a' : 'rgba(255,255,255,.93)'; g.textAlign = 'left'; g.fillText(n.text, tx, n.ty + 0.5)
          }
        }
        for (const s of this.spots) { if (Math.abs(s.vox[a.w] - this.cur[a.w]) > 6 / m.zoom[a.w]) continue; const [x, y] = this.toScreen(p, r, s.vox); g.strokeStyle = s.ok === undefined ? '#fff' : s.ok ? css(this.accent) : '#ff7a66'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fillStyle = g.strokeStyle; g.fill() }
        for (const t of this.marks) { if (t.plane !== p || Math.abs(t.at - this.cur[a.w]) > 0.6) continue; const v = (z: [number, number]) => { const o = [...this.cur] as V3; o[a.u] = z[0]; o[a.v] = z[1]; return this.toScreen(p, r, o) }, A = v(t.a), C = v(t.b), len = Math.hypot((t.a[0] - t.b[0]) * m.zoom[a.u], (t.a[1] - t.b[1]) * m.zoom[a.v]); g.strokeStyle = css(this.accent); g.lineWidth = 1.5; g.beginPath(); g.moveTo(...A); g.lineTo(...C); g.stroke(); for (const e of [A, C]) { g.beginPath(); g.arc(e[0], e[1], 3.5, 0, 7); g.fillStyle = css(this.accent); g.fill() } const s = `${len.toFixed(1)} mm`; g.font = `620 12px ${font}`; const w = g.measureText(s).width, mx = (A[0] + C[0]) / 2, my = (A[1] + C[1]) / 2 - 15; g.fillStyle = css(this.accent); g.beginPath(); g.roundRect(mx - w / 2 - 6, my - 9, w + 12, 18, 6); g.fill(); g.fillStyle = '#10160a'; g.textAlign = 'center'; g.fillText(s, mx, my + 0.5) }
      }
      g.restore()
    }
  }

  private input() {
    const c = this.canvas, pts = new Map<number, { x: number; y: number }>()
    let r: Rect | undefined, from = { x: 0, y: 0 }, moved = false, mode: Tool | 'turn' = 'browse', pinch = 0, acc = 0
    const at = (e: PointerEvent | WheelEvent) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top } }
    const pane = (p: { x: number; y: number }) => this.rects().find((q) => p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y && p.y <= q.y + q.h)
    const put = (p: { x: number; y: number }) => { const v = this.toVox(r!.p as Plane, r!, p.x, p.y), d = this.data!.meta.dim; this.jumping = false; this.cur = v.map((x, i) => clamp(i === AX[r!.p as Plane].w ? this.cur[i]! : Math.floor(x), 0, d[i]! - 1)) as V3; this.touch(); this.onCursor?.() }
    c.addEventListener('pointerdown', (e) => {
      if (!this.data) return
      const p = at(e); pts.set(e.pointerId, p); c.setPointerCapture(e.pointerId)
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y); moved = true; return }
      r = pane(p); from = p; moved = false
      mode = r?.p === 'volume' ? 'turn' : e.button === 2 ? 'window' : e.button === 1 ? 'pan' : this.tool
      if (mode === 'measure' && r && r.p !== 'volume') { const a = AX[r.p], v = this.toVox(r.p, r, p.x, p.y); this.marks.push({ plane: r.p, at: this.cur[a.w], a: [v[a.u], v[a.v]], b: [v[a.u], v[a.v]] }) }
      this.onHover?.(0, 0, 0)
    })
    c.addEventListener('pointermove', (e) => {
      const p = at(e), o = pts.get(e.pointerId)
      if (!this.data) return
      if (!o) { if (e.pointerType !== 'mouse') return; const q = pane(p); const l = q && q.p !== 'volume' ? this.labelAt(this.toVox(q.p, q, p.x, p.y)) : 0, s = this.hidden.has(l) ? 0 : l; if (s !== this.hov) { this.hov = s; this.touch() } this.onHover?.(s, p.x, p.y); return }
      const dx = p.x - o.x, dy = p.y - o.y
      if (!moved && Math.hypot(p.x - from.x, p.y - from.y) < 4) return
      moved = true; pts.set(e.pointerId, p)
      if (!r) return
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y), k = d / (pinch || d); pinch = d; if (r.p === 'volume') this.vz.to = clamp(this.vz.to * k, 0.4, 5); else { this.z[r.p] = clamp(this.z[r.p] * k, 0.6, 12); this.pan[r.p][0] = this.pan[r.p][0] * k + dx / 2; this.pan[r.p][1] = this.pan[r.p][1] * k + dy / 2 } this.touch(); return }
      if (mode === 'turn') { this.yaw.to += dx * 0.009; this.pit.to = clamp(this.pit.to + dy * 0.009, -1.4, 1.4); this.touch() }
      else if (mode === 'window') { this.win.w = clamp(this.win.w + dx * (this.data.meta.mod === 'CT' ? 3 : 0.7), 2, 3000); this.win.c = clamp(this.win.c - dy * (this.data.meta.mod === 'CT' ? 2 : 0.5), -1000, 2000); this.onWindow?.(); this.touch() }
      else if (mode === 'pan') { this.pan[r.p as Plane][0] += dx; this.pan[r.p as Plane][1] += dy; this.touch() }
      else if (mode === 'measure') { const a = AX[r.p as Plane], v = this.toVox(r.p as Plane, r, p.x, p.y); this.marks.at(-1)!.b = [v[a.u], v[a.v]]; this.touch() }
      else if (!this.lock) put(p)
    })
    const up = (e: PointerEvent) => {
      const had = pts.delete(e.pointerId), p = at(e)
      if (pts.size) return
      if (had && mode === 'measure') { const t = this.marks.at(-1); if (t && Math.hypot(t.a[0] - t.b[0], t.a[1] - t.b[1]) < 1) this.marks.pop(); this.onMarks?.(); this.touch() }
      else if (had && !moved && e.type === 'pointerup' && r && r.p !== 'volume' && this.data) { const v = this.toVox(r.p, r, p.x, p.y), l = this.labelAt(v); if (!this.lock) put(p); this.onTap?.({ vox: v, label: this.hidden.has(l) ? 0 : l, plane: r.p }) }
    }
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up)
    c.addEventListener('pointerleave', () => { if (this.hov) { this.hov = 0; this.touch() } this.onHover?.(0, 0, 0) })
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    c.addEventListener('wheel', (e) => {
      const p = at(e), q = pane(p); if (!q || !this.data) return
      e.preventDefault()
      if (q.p === 'volume') { this.vz.to = clamp(this.vz.to * Math.exp(-e.deltaY * 0.001), 0.4, 5); this.touch(); return }
      if (e.ctrlKey || e.metaKey) { const k = Math.exp(-e.deltaY * 0.004), was = this.z[q.p]; this.z[q.p] = clamp(was * k, 0.6, 12); const f = this.z[q.p] / was, cx = p.x - q.x - q.w / 2, cy = p.y - q.y - q.h / 2; this.pan[q.p] = [cx - (cx - this.pan[q.p][0]) * f, cy - (cy - this.pan[q.p][1]) * f]; this.touch(); return }
      acc += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY; const n = Math.trunc(acc / 34); if (n) { acc -= n * 34; this.slice(q.p, -clamp(n, -6, 6)) }
    }, { passive: false })
  }
}
