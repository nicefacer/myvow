/**
 * Every test file is a module.
 *
 * A TypeScript file with no top-level `import` or `export` is a script, not a
 * module, and its top-level declarations land in one shared global scope. Two
 * script-shaped test files that each declare `const TEST_DB` compile fine on
 * their own and fail `tsc` together, in files neither author touched -- and
 * Jest still passes, because Jest wraps each file in its own closure and never
 * sees the conflict. So the failure arrives late, in CI, pointing at innocent
 * code.
 *
 * Three files were script-shaped when this test was written, and the fourth
 * and fifth collided. Fixing those three without this guard would just reset
 * the clock, so the rule is checked rather than remembered.
 *
 * The fix in each case is one line: `export {}`.
 */
import { readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'

const TEST_ROOT = join(__dirname)

/** Every .ts/.tsx test-suite file under __tests__, recursively. */
function testFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      // Fixtures and helper data are not test suites.
      if (entry === 'fixtures' || entry === '__snapshots__' || entry === 'node_modules') continue
      found.push(...testFiles(full))
      continue
    }
    if (/\.(test|spec)\.tsx?$/.test(entry)) found.push(full)
  }
  return found
}

/**
 * Whether the file has a top-level import or export.
 *
 * Deliberately crude: a line that starts with `import ` or `export `, ignoring
 * indentation so a nested one does not count. It is the same shape the
 * compiler cares about, and a crude check that is obviously right beats a
 * clever one that is hard to trust.
 */
function isModule(source: string): boolean {
  return source
    .split('\n')
    .some((line) => /^(import |import\(|import\{|export |export\{)/.test(line))
}

describe('test files are modules, not scripts', () => {
  const files = testFiles(TEST_ROOT)

  it('finds the test suite', () => {
    expect(files.length).toBeGreaterThan(100)
  })

  it.each(files.map((f) => [f.replace(`${TEST_ROOT}/`, ''), f]))(
    '%s has a top-level import or export',
    (_name, full) => {
      const source = readFileSync(full as string, 'utf8')
      if (isModule(source)) return
      throw new Error(
        `${_name} is a script, not a module: it has no top-level import or export, ` +
          'so its top-level declarations share a global scope with every other ' +
          'script-shaped test file. Add `export {}` near the top.'
      )
    }
  )
})
