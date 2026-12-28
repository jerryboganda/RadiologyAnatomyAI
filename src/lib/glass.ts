/**
 * Real refraction for the floating glass, Chromium only: a displacement map shaped like the element
 * bends whatever is behind its rim. Other browsers keep the plain blur from base.css.
 */
import { settings, setSettings } from './settings'
const ok = CSS.supports('backdrop-filter', 'url(#a) blur(1px)') && /Chrome\//.test(navigator.userAgent)
let svg: SVGSVGElement | undefined
let n = 0
export function lens(el: HTMLElement, strength = 26, rim = 16) {
  if (!ok) return () => {}
  if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('style', 'position:absolute;width:0;height:0'); svg.setAttribute('aria-hidden', 'true'); document.body.append(svg) }
  const id = `lens${++n}`, f = document.createElementNS(svg.namespaceURI, 'filter') as SVGFilterElement
  f.id = id; f.setAttribute('color-interpolation-filters', 'sRGB'); f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', '100%'); f.setAttribute('height', '100%')
  svg.append(f)
  let W = 0, H = 0
  const draw = () => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight)
    if (!w || !h || (w === W && h === H)) return
    W = w; H = h
    const k = Math.min(1, 220 / Math.max(w, h)), cw = Math.max(8, Math.round(w * k)), ch = Math.max(8, Math.round(h * k)), c = document.createElement('canvas'); c.width = cw; c.height = ch
    const g = c.getContext('2d')!, d = g.createImageData(cw, ch), r = Math.min(parseFloat(getComputedStyle(el).borderRadius) || 18, w / 2, h / 2)
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const px = (x + 0.5) / k - w / 2, py = (y + 0.5) / k - h / 2, qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r)
      const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r, t = Math.max(0, 1 + dist / rim), a = t * t
      let nx = qx > 0 && qy > 0 ? qx : qx > qy ? 1 : 0, ny = qx > 0 && qy > 0 ? qy : qx > qy ? 0 : 1; const l = Math.hypot(nx, ny) || 1; nx = (nx / l) * Math.sign(px); ny = (ny / l) * Math.sign(py)
      const i = (y * cw + x) * 4; d.data[i] = 128 - nx * a * 127; d.data[i + 1] = 128 - ny * a * 127; d.data[i + 2] = 128; d.data[i + 3] = 255
    }
    g.putImageData(d, 0, 0)
    f.innerHTML = `<feImage href="${c.toDataURL()}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="${strength}" xChannelSelector="R" yChannelSelector="G"/>`
    el.style.setProperty('--lens', `url(#${id})`)
    el.dataset.lens = ''
  }
  const ro = new ResizeObserver(draw); ro.observe(el); draw()
  return () => { ro.disconnect(); f.remove() }
}
/** Step glass down when the 3D view cannot hold its frame rate with it on. Never steps back up by itself. */
let slow = 0
export function watchFps(fps: number) {
  if (!settings.autoGlass || settings.glass === 'solid') return
  slow = fps < 32 ? slow + 1 : Math.max(0, slow - 2)
  if (slow > 90) { slow = 0; setSettings('glass', settings.glass === 'full' ? 'reduced' : 'solid') }
}
