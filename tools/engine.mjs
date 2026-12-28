// Builds the Rust engine into src/engine/core. Part of `npm run build` and `npm run dev`; quick when nothing changed.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const dir = fileURLToPath(new URL('../engine/', import.meta.url)), out = fileURLToPath(new URL('../src/engine/core/', import.meta.url))
const run = (c, a) => execFileSync(c, a, { cwd: dir, stdio: 'inherit' })
const want = /wasm-bindgen = "=([\d.]+)"/.exec(readFileSync(`${dir}Cargo.toml`, 'utf8'))[1], ext = process.platform === 'win32' ? '.exe' : '', tool = `${dir}.tools/bin/wasm-bindgen${ext}`
if (!existsSync(tool)) run('cargo', ['install', 'wasm-bindgen-cli', '--version', want, '--locked', '--root', '.tools'])
run('cargo', ['build', '--release', '--quiet', '--target', 'wasm32-unknown-unknown'])
const wasm = `${dir}target/wasm32-unknown-unknown/release/strata_engine.wasm`, made = `${out}strata_engine_bg.wasm`
if (!existsSync(made) || statSync(made).mtimeMs < statSync(wasm).mtimeMs) run(tool, [wasm, '--target', 'web', '--out-dir', out])
