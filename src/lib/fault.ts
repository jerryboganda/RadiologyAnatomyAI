export class ApiError extends Error { constructor(message: string, public code: 'offline' | 'server' | 'declined' | 'invalid' | 'conflict' | 'auth' = 'server', public field?: string) { super(message) } }
export const OFFLINE = 'You are offline. Nothing was lost; try again when you are back.', DOWN = 'The server did not answer. Your changes are still here.'

const told = new Set<string>(); let left = 0
/** The page is being left or starts afresh. What breaks off in the next seconds is no fault and no reason to load again. */
export const leave = () => { left = Date.now() }, away = () => Date.now() - left < 10_000
/** Tells the server that a page stopped working: the address and the message, nobody's name. Known answers of the server and a lost connection are not faults. */
export function fault(e: unknown) {
  const said = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
  if (__PREVIEW__ || e instanceof ApiError || !navigator.onLine || away() || told.size > 4 || told.has(said) || /AbortError|TimeoutError|ResizeObserver loop|Failed to fetch$|Load failed$|NetworkError/.test(said)) return
  told.add(said); void fetch('/api/faults', { method: 'POST', headers: { 'x-strata': '1', 'content-type': 'application/json' }, body: JSON.stringify({ place: location.pathname, said: said.slice(0, 300) }), keepalive: true }).catch(() => {})
}
