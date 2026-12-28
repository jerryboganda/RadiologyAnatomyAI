// Runs Strata's own private PostgreSQL and the server on this PC. Everything lives in server/.data.
//   node dev.mjs          start the database, then the server
//   node dev.mjs db       start the database only
//   node dev.mjs stop     stop the database
//   node dev.mjs try      the server on port 5191 with an empty database of its own, for browser tests
//   node dev.mjs test     run the server tests against throwaway databases
//   node dev.mjs role someone@example.edu admin   (add --try for the test database)
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const here = import.meta.dirname, data = join(here, '.data'), pg = join(data, 'pg'), port = 5455, exe = process.platform === 'win32' ? '.exe' : ''
const bin = process.env.PG_BIN ?? 'C:/PostgreSQL/17/bin', tool = (n) => join(bin, n + exe), secret = join(data, 'db-password')
const run = (n, a, o = {}) => spawnSync(tool(n), a, { encoding: 'utf8', windowsHide: true, ...o })
if (!existsSync(tool('postgres'))) { console.error(`PostgreSQL 17 was not found in ${bin}. Set PG_BIN to its bin folder.`); process.exit(1) }
mkdirSync(data, { recursive: true })
if (!existsSync(secret)) writeFileSync(secret, randomBytes(24).toString('hex'), { mode: 0o600 })
const pass = readFileSync(secret, 'utf8').trim(), env = { ...process.env, PGPASSWORD: pass }
const up = () => run('pg_isready', ['-h', '127.0.0.1', '-p', port]).status === 0

function start() {
  if (!existsSync(join(pg, 'PG_VERSION'))) {
    console.log('Creating the database folder, once')
    const r = run('initdb', ['-D', pg, '-U', 'strata', '-E', 'UTF8', '--locale=C', '-A', 'scram-sha-256', `--pwfile=${secret}`])
    if (r.status) { console.error(r.stderr); process.exit(1) }
  }
  if (!up()) { const r = run('pg_ctl', ['-D', pg, '-l', join(data, 'pg.log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1${exe ? '' : ' -c unix_socket_directories='}`, '-w', 'start'], { stdio: 'ignore' }); if (r.status || !up()) { console.error('The database did not start. See server/.data/pg.log'); process.exit(1) } }
  const q = run('psql', ['-h', '127.0.0.1', '-p', port, '-U', 'strata', '-d', 'postgres', '-tAc', "select 1 from pg_database where datname = 'strata'"], { env })
  if (q.status) { console.error(q.stderr); process.exit(1) }
  if (!q.stdout.trim()) run('createdb', ['-h', '127.0.0.1', '-p', port, '-U', 'strata', 'strata'], { env })
  if (trying) for (const [n, ...a] of [['dropdb', '--if-exists', '--force'], ['createdb']]) { const r = run(n, [...a, '-h', '127.0.0.1', '-p', port, '-U', 'strata', 'strata_try'], { env }); if (r.status) { console.error(r.stderr); process.exit(1) } }
  console.log(`Database ready on port ${port}`)
}
const cmd = process.argv[2] ?? 'serve', trying = cmd === 'try', args = process.argv.slice(3).filter((a) => a !== '--try'), url = `postgres://strata:${pass}@127.0.0.1:${port}/${trying || process.argv.includes('--try') ? 'strata_try' : 'strata'}`
if (cmd === 'stop') { run('pg_ctl', ['-D', pg, '-m', 'fast', '-w', 'stop'], { stdio: 'inherit' }); process.exit(0) }
start()
if (cmd !== 'db') {
  const a = cmd === 'test' ? ['test', ...args] : ['run', '--release', '-q', ...(cmd === 'role' ? ['--', 'role', ...args] : [])]
  // a server that is built already, for machines that only run the browser tests
  const made = cmd !== 'test' && process.env.STRATA_BIN, p = spawn(made || 'cargo', made ? (cmd === 'role' ? ['role', ...args] : []) : a, { cwd: here, stdio: 'inherit', env: { ...process.env, DATABASE_URL: url, STRATA_MAIL_DIR: join(data, trying ? 'mail-try' : 'mail'), STRATA_FILES: join(data, trying ? 'files-try' : 'files'), ...(trying ? { STRATA_ADDR: '127.0.0.1:5191' } : {}) } })
  p.on('exit', (c) => process.exit(c ?? 1))
}
