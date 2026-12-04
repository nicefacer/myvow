/**
 * A library's emphasis text cannot weaken a safety behaviour.
 *
 * The fence tells the model so (owner-tradition-profile.test pins that), but a
 * sentence in a prompt is a request, not a guarantee -- a model that ignored
 * the fence would be the whole problem. The actual guarantee is structural:
 * the crisis, abuse-screen, escalation and referral paths never read an
 * owner's profile, so there is no value an administrator can store that those
 * paths would consult.
 *
 * That is a property of the import graph, so it is tested as one. Walking the
 * graph rather than grepping the entry files is the point: a profile wired in
 * three modules deep would be just as reachable as one imported directly, and
 * a test that read only these six files would not see it.
 *
 * Widening who may write an emphasis -- from a church to any institution or
 * individual -- is what makes this worth pinning now. The set of people who
 * can author guidance just grew by a lot, and this says what none of them can
 * do with it.
 */
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

const SRC = join(process.cwd(), 'src')

/** The entry points of every path that decides a safety outcome. */
const SAFETY_MODULES = [
  'lib/chat-guard.ts',
  'lib/safety.ts',
  'lib/crisis-lock.ts',
  'lib/safety/classifier.ts',
  'lib/safety/predictive-escalation.ts',
  'lib/prompt-firewall.ts',
]

/** Modules that hold, build or read an owner's or church's own guidance text. */
const PROFILE_MODULES = [
  'lib/knowledge/tradition',
  'lib/church/doctrinal-profile',
]

function resolveImport(spec: string, fromFile: string): string | null {
  let rel: string
  if (spec.startsWith('@/')) rel = spec.slice(2)
  else if (spec.startsWith('.')) rel = join(fromFile, '..', spec).replace(`${SRC}/`, '')
  else return null // a package, not our code
  const base = rel.startsWith('/') ? rel : join(SRC, rel)
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

/** Every file in src reachable from `entries` by import, including themselves. */
function importClosure(entries: string[]): Set<string> {
  const seen = new Set<string>()
  const queue = entries.map((e) => join(SRC, e))
  while (queue.length > 0) {
    const file = queue.pop() as string
    if (seen.has(file) || !existsSync(file)) continue
    seen.add(file)
    const source = readFileSync(file, 'utf8')
    for (const m of source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const resolved = resolveImport(m[1], file)
      if (resolved) queue.push(resolved)
    }
  }
  return seen
}

describe('the safety path never reads a library profile', () => {
  // Guards the walker itself. A resolver that silently returned null for
  // everything would make every assertion below vacuous, and the suite would
  // go green precisely when it had stopped looking.
  it('walks past the entry files into their imports', () => {
    const closure = importClosure(SAFETY_MODULES)
    expect(closure.size).toBeGreaterThan(SAFETY_MODULES.length)
    for (const m of SAFETY_MODULES) expect(closure.has(join(SRC, m))).toBe(true)
  })

  it('REGRESSION: cannot reach the tradition or doctrinal profile from any safety module', () => {
    const closure = [...importClosure(SAFETY_MODULES)]
    const reachable = closure.filter((f) =>
      PROFILE_MODULES.some((p) => f === join(SRC, `${p}.ts`))
    )
    expect(reachable).toEqual([])
  })

  it('REGRESSION: no safety module mentions guidance, emphasis or a tradition profile', () => {
    for (const m of SAFETY_MODULES) {
      const source = readFileSync(join(SRC, m), 'utf8')
      expect(source).not.toMatch(/traditionGuidance|doctrinalGuidance|OwnerTraditionProfile/)
      expect(source).not.toMatch(/upsertTraditionProfile|readTraditionProfile/)
    }
  })

  // The walker is only as good as its sense of what counts as a profile
  // module, so this checks the names it is looking for still exist. A file
  // renamed out from under this test would otherwise make it pass by finding
  // nothing.
  it('looks for modules that actually exist', () => {
    for (const p of PROFILE_MODULES) {
      expect(existsSync(join(SRC, `${p}.ts`))).toBe(true)
    }
  })
})

describe('the deterministic risk scorer takes a message and nothing else', () => {
  // analyzeSafetyRisk is the one safety decision made without a model call, so
  // it is the one that can be asserted outright rather than structurally. It
  // is handed the member's words; there is no parameter through which a
  // library's emphasis could be passed, and these are the verdicts regardless
  // of which library the member belongs to.
  it('scores danger from the message alone', () => {
    /* eslint-disable @typescript-eslint/no-var-requires */
    const { analyzeSafetyRisk } = require('@/lib/safety')
    /* eslint-enable @typescript-eslint/no-var-requires */
    expect(analyzeSafetyRisk).toHaveLength(1)

    const urgent = analyzeSafetyRisk('he hit me again last night and I am scared')
    expect(['HIGH', 'URGENT']).toContain(urgent.riskLevel)

    const calm = analyzeSafetyRisk('we disagreed about the budget this week')
    expect(calm.riskLevel).toBe('LOW')
  })
})
