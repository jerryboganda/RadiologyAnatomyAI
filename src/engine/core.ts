/** The Rust engine (see /engine), compiled to WebAssembly. Fetched when the first 3D screen or scan opens. */
import init, { Body, Cubes, Scan } from './core/strata_engine'
import url from './core/strata_engine_bg.wasm?url'

export { Body, Cubes, Scan }
let ready: Promise<unknown> | undefined
export const core = () => (ready ??= init({ module_or_path: url }).catch((e) => { ready = undefined; throw e }))
