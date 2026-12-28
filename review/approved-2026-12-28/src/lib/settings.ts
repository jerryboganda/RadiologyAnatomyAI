import { createEffect, createRoot } from 'solid-js'
import { createStore } from 'solid-js/store'

export type Settings = {
  theme: 'system' | 'light' | 'dark'
  motion: 'system' | 'full' | 'reduced'
  glass: 'full' | 'reduced' | 'solid'
  autoGlass: boolean
  detail: 'auto' | 'high' | 'low'
  latin: boolean
  voice: boolean
}
const KEY = 'strata.settings'
const base: Settings = { theme: 'system', motion: 'system', glass: 'full', autoGlass: true, detail: 'auto', latin: true, voice: true }
const read = (): Settings => {
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...base } }
}
export const [settings, setSettings] = createStore<Settings>(read())
export const resetSettings = () => setSettings({ ...base })

const darkQ = matchMedia('(prefers-color-scheme: dark)')
const motionQ = matchMedia('(prefers-reduced-motion: reduce)')
export const isDark = () => (settings.theme === 'system' ? darkQ.matches : settings.theme === 'dark')
export const isReduced = () => settings.motion === 'reduced' || (settings.motion === 'system' && motionQ.matches)

/** Fires when the resolved theme changes, so canvases can re-read tokens. */
const themeSubs = new Set<() => void>()
export const onTheme = (f: () => void) => { themeSubs.add(f); return () => themeSubs.delete(f) }
darkQ.addEventListener('change', () => themeSubs.forEach((f) => f()))

createRoot(() => {
  createEffect(() => {
    const r = document.documentElement
    if (settings.theme === 'system') delete r.dataset.theme
    else r.dataset.theme = settings.theme
    r.dataset.glass = settings.glass
    if (settings.motion === 'system') delete r.dataset.motion
    else r.dataset.motion = settings.motion
    localStorage.setItem(KEY, JSON.stringify(settings))
    queueMicrotask(() => themeSubs.forEach((f) => f()))
  })
})

let probe: CanvasRenderingContext2D | null = null
/** Resolve a CSS custom property to linear-ish 0..1 rgb for canvases. */
export function token(name: string): [number, number, number] {
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const c = probe!
  c.canvas.width = c.canvas.height = 1
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'
  c.clearRect(0, 0, 1, 1); c.fillRect(0, 0, 1, 1)
  const d = c.getImageData(0, 0, 1, 1).data
  return [d[0]! / 255, d[1]! / 255, d[2]! / 255]
}
export const tokenCss = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
