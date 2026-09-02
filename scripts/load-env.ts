import fs from 'fs'
import path from 'path'

/**
 * Minimal .env loader for the standalone scripts in this folder.
 *
 * Next.js and the Prisma CLI each load .env themselves, but a bare ts-node
 * process does not — so without this the backfills come up with no
 * DATABASE_URL or ENCRYPTION_KEY and fail in a confusing way. Written by hand
 * rather than pulling in `dotenv`, which is not currently a dependency and is
 * not worth adding for three one-off scripts.
 *
 * Import this before anything that reads process.env. Existing environment
 * variables always win, so CI and production settings are never overwritten by
 * a stray local file.
 */
function load(file: string): void {
  const full = path.resolve(process.cwd(), file)
  if (!fs.existsSync(full)) return

  for (const raw of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue

    const eq = line.indexOf('=')
    if (eq === -1) continue

    const key = line.slice(0, eq).trim()
    if (!key || key in process.env) continue

    let value = line.slice(eq + 1).trim()
    // Strip one matching pair of surrounding quotes, if present.
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) {
      value = value.slice(1, -1)
    }
    process.env[key] = value
  }
}

load('.env.local')
load('.env')

/**
 * Teach bare ts-node the `@/*` -> `src/*` alias.
 *
 * Next.js and the bundler apply tsconfig `paths` themselves; a plain ts-node
 * process does not, so importing anything under src/lib that uses the alias
 * fails to resolve. Patching the CommonJS resolver is enough here and avoids
 * adding `tsconfig-paths` as a dependency for three scripts.
 */
const Module = require('module') as {
  _resolveFilename(request: string, ...rest: unknown[]): string
}
const resolveFilename = Module._resolveFilename
Module._resolveFilename = function (request: string, ...rest: unknown[]): string {
  const aliased = request.startsWith('@/')
    ? path.resolve(process.cwd(), 'src', request.slice(2))
    : request
  return resolveFilename.call(this, aliased, ...rest)
}
