import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

/**
 * Every module on the MODEL's path, read as text.
 *
 * Three sources, so the fence grows by itself instead of waiting for someone
 * to remember to widen it:
 *
 *  1. Anything that imports a model client (openai, the ai SDK, @ai-sdk/*,
 *     @anthropic-ai/*, or src/lib/ai/together). A new surface that calls a
 *     model is fenced the moment it imports one, wherever it lives.
 *  2. The directories that are the assistant by definition.
 *  3. Files that shape what the model is asked or may answer without importing
 *     a client themselves.
 *
 * Deliberately not all of src/app/api/chatrestore: resume/route.ts lives there
 * and legitimately reads the step-up timestamp, because the member's own
 * session reaches it and the model never does. A glob over the whole namespace
 * would fail this test on correct code, and a test that cries wolf gets
 * weakened.
 */
const MODEL_ROOTS = ['src/lib/ai', 'src/app/api/chatrestore/chat', 'src/lib/chatrestore']
const MODEL_ADJACENT = [join('src/lib', 'covenant-response-schema.ts')]
const MODEL_CLIENT_IMPORT =
  /(?:from|import|require\()\s*['"](?:openai|ai|together-ai|@ai-sdk\/[^'"]+|@anthropic-ai\/[^'"]+|(?:@\/lib\/ai\/|\.{1,2}\/(?:ai\/)?)together)['"]/

function aiSurfaceFiles(): string[] {
  const out = new Set<string>()
  const isSource = (f: string) => /\.tsx?$/.test(f)
  for (const root of MODEL_ROOTS) {
    try {
      statSync(root)
    } catch {
      continue
    }
    for (const f of walk(root)) if (isSource(f)) out.add(f)
  }
  for (const f of MODEL_ADJACENT) out.add(f)
  for (const f of walk('src')) {
    if (isSource(f) && MODEL_CLIENT_IMPORT.test(readFileSync(f, 'utf8'))) out.add(f)
  }
  return [...out]
}

/** Every .ts, .tsx and .prisma file under a root, skipping build output. */
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === '.next' || entry === '.claude') continue
      walk(full, out)
    } else if (/\.(ts|tsx|prisma)$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

/**
 * The prompt-injection boundary.
 *
 * Prompt injection is not a weakness in an authentication protocol, and no
 * algorithm inside the login flow can repair it. A model that can be talked
 * into misusing a capability is only dangerous if it HOLDS the capability. So
 * the defence is capability, not wording: the assistant cannot reach the auth
 * path, therefore no instruction smuggled into a conversation, a case profile,
 * a scripture note or an uploaded document can reach it either.
 *
 * These tests are the fence. A future tool registration that crosses it fails
 * the build rather than shipping.
 */
describe('the assistant cannot reach the auth path', () => {
  const FORBIDDEN = [
    'auth-code-store',
    'auth-code-delivery',
    'trusted-device',
    'issueCode',
    'verifyCode',
    'mintTrustedDevice',
    'checkTrustedDevice',
    'loginVerifiedAt',
    'stepUpVerifiedAt',
    'signIn(',
  ]

  it('actually finds the files it is meant to fence', () => {
    // An empty surface would make every assertion below pass for the wrong
    // reason, e.g. after a directory rename.
    const files = aiSurfaceFiles()
    expect(files.length).toBeGreaterThan(5)
    expect(files).toEqual(
      expect.arrayContaining([
        join('src/lib/ai', 'together.ts'),
        join('src/app/api/chatrestore/chat', 'route.ts'),
        // Reached by the import walk, not by a root: the fence must find a
        // model surface wherever it lives.
        join('src/lib', 'covenant-plan.ts'),
        join('src/lib', 'covenant-response-schema.ts'),
        join('src/lib/sermons', 'ai.ts'),
        join('src/lib/safety', 'classifier.ts'),
      ]),
    )
  })

  it.each(FORBIDDEN)('does not reference %s anywhere on the AI surface', (needle) => {
    const offenders = aiSurfaceFiles().filter((f) => readFileSync(f, 'utf8').includes(needle))
    expect(offenders).toEqual([])
  })

  it('never puts a code, a code hash, a device token, a pepper or a cookie name in reach of a prompt', () => {
    const offenders = aiSurfaceFiles().filter((f) => {
      const src = readFileSync(f, 'utf8')
      return /codeHash|tokenHash|AUTH_CODE_PEPPER|TRUSTED_DEVICE_COOKIE|myvow_device/.test(src)
    })
    expect(offenders).toEqual([])
  })

  /**
   * The strongest form of the property, and the one actually true today: the
   * assistant is given no tools, so there is no capability to misuse however
   * persuasive the text in a conversation is. If this ever has to change, the
   * tool added must not be able to reach the auth path, and the FORBIDDEN list
   * above is what checks that.
   */
  it('hands the model no tools at all', () => {
    // Any `tools:` assignment trips it, not only a literal list: a growing
    // registry is written `tools: myTools` or `tools: buildTools()`.
    const offenders = aiSurfaceFiles().filter((f) => {
      const src = readFileSync(f, 'utf8')
      return /\btool_choice\b|\bfunction_call\b|\btools\s*:/.test(src)
    })
    expect(offenders).toEqual([])
  })
})

describe('the auth path takes no instruction from content', () => {
  it('decides verification from a database row and nothing else', () => {
    const store = readFileSync('src/lib/auth-code-store.ts', 'utf8')
    // The only thing that can return ok:true is a codeMatches against a row
    // this member owns. No branch is reachable from text.
    const okReturns = store.match(/return\s*\{\s*ok:\s*true/g) ?? []
    expect(okReturns).toHaveLength(1)
    expect(store).toContain('codeMatches(raw, live.codeHash)')
  })

  it('reaches that one success only through a row scoped to the member', () => {
    const store = readFileSync('src/lib/auth-code-store.ts', 'utf8')
    const owned = store.indexOf('where: { userId, purpose }')
    const compare = store.indexOf('!codeMatches(raw, live.codeHash)')
    const success = store.search(/return\s*\{\s*ok:\s*true/)
    expect(owned).toBeGreaterThan(-1)
    expect(compare).toBeGreaterThan(owned)
    expect(success).toBeGreaterThan(compare)
  })
})

describe('the passkey system is gone', () => {
  it('leaves no passkey or webauthn identifier in the source tree', () => {
    const offenders = walk('src')
      .concat(['prisma/schema.prisma'])
      .filter((f) => /passkey|webauthn/i.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })

  // Three suites keep the word on purpose, as negative assertions that the old
  // factor is not offered (crisis-lock-render, login-form-handoff, login-gate).
  // What must not survive anywhere is a fixture still speaking the old
  // vocabulary, which would pass or fail for the wrong reason.
  it('leaves no session or database fixture in the old vocabulary', () => {
    const offenders = walk('__tests__')
      .filter((f) => !/auth-agent-boundary.test.ts$/.test(f))
      .filter((f) => /passkeyVerified|passkeyEnabled|currentChallenge|webauthn/i.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })

  it('does not depend on @simplewebauthn any more', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
    const deps = { ...pkg.dependencies, ...pkg.devDependencies }
    expect(Object.keys(deps).filter((d) => d.includes('simplewebauthn'))).toEqual([])
  })
})
