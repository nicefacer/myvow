const nextJest = require('next/jest')

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files in your test environment
  dir: './',
})

// Add any custom config to be passed to Jest
const customJestConfig = {
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testEnvironment: 'jest-environment-jsdom',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  // Run test files serially. The `*.integration.test.ts` suites share the one
  // `myvow_test` database and deliberately do not clean up (append-only audit
  // tables can't be torn down), so under parallel workers they race — one
  // suite's rows land inside another's aggregate query and the k-anonymity
  // assertions in analytics-queries flake intermittently. Serial execution
  // removes the race; the whole suite runs in ~27s either way, so the cost is
  // negligible. `npm test` is the command to use: it gets this serialisation
  // from here, so `--runInBand` adds nothing and actively hurts -- see
  // workerIdleMemoryLimit below.
  maxWorkers: 1,

  // Jest's default per-test timeout is 5 seconds, which is the wrong budget
  // for this suite: most files here are INTEGRATION tests that create rows in
  // a real Postgres, and a few of them legitimately take longer than that on a
  // loaded machine -- a testimonial with media, a contact form with its
  // durable rate limit, a group application and its approval.
  //
  // The symptom was a set of failures that moved between runs and looked like
  // broken code: "Exceeded timeout of 5000 ms" on a test that passes when run
  // alone. Suites that set their own jest.setTimeout(30_000) were immune,
  // which is why about a third of the integration files have that line -- each
  // one added after somebody chased the same ghost.
  //
  // This is the floor under all of them. It only changes how long a genuinely
  // hung test waits before failing; a passing test is not slowed by it.
  testTimeout: 30_000,

  // React's scheduler creates a MessageChannel per render, and jsdom has no
  // MessagePort so jest.setup.ts polyfills one from worker_threads. Those
  // ports hold Node's event loop open and the scheduler never closes them, so
  // any suite that renders a component finishes green and then hangs forever.
  // unref() on the ports does not help -- the scheduler re-arms them.
  //
  // Safe here because maxWorkers is 1 and every suite is synchronous or
  // awaited: there is no in-flight work to truncate. Revisit if a suite ever
  // needs real async teardown.
  forceExit: true,

  // Recycle the worker when its heap passes this.
  //
  // The suite leaks by design: jest.setup.ts polyfills MessagePort from
  // worker_threads for React's scheduler (see the note above forceExit), and
  // the scheduler never closes those ports, so every suite that renders a
  // component leaves some behind. Serially, with nothing recycling, that
  // accumulates across all ~330 files in one heap -- measured at 1114 MB for
  // the non-integration half alone, against a default ceiling near 2 GB. Add
  // the integration half and the run dies with "Reached heap limit" partway
  // through, which reports as a crash rather than as any test failing: no
  // verdict at all.
  //
  // 1 GB rather than something tighter: it is half the ceiling, so the run
  // cannot approach it however many suites are added, while recycling rarely
  // enough that the integration suites are not constantly reopening Postgres
  // connections. Measured peak with recycling on: 505 MB.
  //
  // This only applies to worker processes, so do NOT pass `--runInBand`: that
  // runs every suite in Jest's own process, where there is no worker to
  // recycle and this setting does nothing. `maxWorkers: 1` above already gives
  // the serial execution the integration suites need.
  workerIdleMemoryLimit: '1024MB',

  // Where Jest is allowed to look for tests, as an ALLOWLIST.
  //
  // Every one of the ~340 suites lives in <rootDir>/__tests__ and none lives
  // in src, so naming the two directories is exact. Unlike the patterns
  // below, `roots` takes PATHS rather than regexes, so Jest normalises the
  // separators itself and it cannot be defeated by the Windows spelling
  // problem described above -- nor undone by a CLI
  // `--testPathIgnorePatterns`, which replaces that list but not this one.
  //
  // The symptom both of these fix: a run reports suites under
  // `.claude/worktrees/agent-<id>/__tests__/`, which are whole stale copies
  // of this repository. Every suite then runs once per copy, against code
  // that may be months old, and the heap dies partway through.
  roots: ['<rootDir>/__tests__', '<rootDir>/src'],
}

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
/**
 * ESM-only packages the test suite needs transpiled.
 *
 * `ai`, `@ai-sdk` and `@workflow` are imported by the tests themselves --
 * scripture-schema.test.ts pulls in zodSchema to assert the JSON Schema the
 * model actually receives.
 *
 * The `sanitize-html` chain is here for a different reason: it is imported by
 * src/lib/security/sanitize-html.ts, which is production code, and every one
 * of its parser dependencies declares `"type": "module"`. Next bundles those
 * without help; Jest's CJS transform does not, and a suite that reaches the
 * sanitizer fails to parse with "Cannot use import statement outside a
 * module" pointing at node_modules/htmlparser2. Listing the whole chain
 * rather than htmlparser2 alone because each one imports the next.
 */
const TEST_ONLY_ESM = [
  'ai',
  '@ai-sdk',
  '@workflow',
  'htmlparser2',
  'domhandler',
  'domutils',
  'dom-serializer',
  'domelementtype',
  'entities',
]

/**
 * An absolute path, rewritten as a regex that matches it under either
 * separator spelling -- the same need that `[/\\]` covers in the patterns
 * below. Regex metacharacters in the path are escaped (the `.` of a
 * `.claude`, and whatever lives in a user's directory name) and every run of
 * separators becomes `[/\\]`.
 *
 * The drive letter becomes a two-case class because Windows hands the same
 * directory back as `D:\` or `d:\` depending on who asked, and an anchored
 * pattern that misses on case would silently stop ignoring anything -- which
 * is the duplicate-collection bug below, back again and just as quiet.
 */
function pathAsPattern(absolutePath) {
  return absolutePath
    .split(/[/\\]+/)
    .map((segment, index) => {
      const escaped = segment.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
      return index === 0 && /^[A-Za-z]:$/.test(segment)
        ? `[${segment[0].toUpperCase()}${segment[0].toLowerCase()}]:`
        : escaped
    })
    .join(String.raw`[/\\]`)
}

/**
 * Jest's `rootDir` is the directory holding this config file. Jest has not
 * filled it in by the time this module builds its patterns -- `rootDir` is
 * absent from the object `next/jest` resolves -- so take it from `__dirname`,
 * which is that same directory by definition.
 */
const ROOT_DIR_PATTERN = pathAsPattern(__dirname)

/**
 * Agent- and editor-made worktrees inside the repository.
 *
 * REGEXES, not paths, and deliberately written with no `<rootDir>` and no
 * bare slash. `testPathIgnorePatterns` entries are matched as regular
 * expressions against the absolute path, and `<rootDir>` substitutes the
 * platform's own spelling -- so `<rootDir>/.claude/worktrees/` becomes
 *
 *   C:\Users\user\Desktop\myvow/.claude/worktrees/
 *
 * on Windows: backslashes up to the root, forward slashes after it. That
 * matches no real path, so the pattern silently does nothing there. It is
 * almost certainly why the duplicate `.kilo/` suites this file was written to
 * exclude kept being collected, and why the slice-22b1 plan ended up passing
 * `"\.claude"` on the command line instead -- a pattern with no separator in
 * it, which is the only reason that one worked.
 *
 * `[/\\]` accepts either separator, so these hold on both platforms. The
 * `${ROOT_DIR_PATTERN}` prefix is hand-built for the same reason: it is the
 * running rootDir turned into a separator-agnostic regex rather than
 * interpolated raw, so it cannot reintroduce the mixed spelling above.
 *
 * That prefix is the other half of the story. Being matched against the
 * ABSOLUTE path, an unanchored `[/\\]\.claude[/\\]worktrees[/\\]` matches the
 * checkout Jest is running IN exactly as readily as the copies it means to
 * skip. Run from `.claude/worktrees/<name>`, it ignored every one of that
 * checkout's own ~340 suites and reported "No tests found ... 0 matches" --
 * and since that is a normal-looking summary, a piped or tailed `npm test`
 * there read as a clean run against code nothing had tested. Agent sessions
 * work in those worktrees, so that was all of them.
 *
 * Anchoring to the running rootDir keeps both directions. From the main
 * checkout rootDir is the repo root, so every `.claude/worktrees/` and
 * `.kilo/` copy under it still matches and is still skipped -- unchanged. From
 * inside a worktree rootDir is that worktree, so its own path no longer
 * matches, while a copy nested deeper inside it still does. Sibling worktrees
 * and the parent repo need no pattern at all: `roots` above is an allowlist of
 * `<rootDir>` subdirectories, so nothing outside the running checkout is ever
 * a candidate.
 *
 * Do not repeat these patterns in the `test:unit` script in package.json;
 * unanchored copies there are what broke it, bringing back the silent "No
 * tests found" run inside a worktree. A CLI `--testPathIgnorePatterns`
 * REPLACES the whole testPathIgnorePatterns array, so the script's flag (the
 * integration and node_modules exclusions only) drops EDITOR_WORKTREES from
 * that option. Worktree copies are still kept out, by `roots` (an allowlist the
 * flag cannot replace) plus the module and watch ignore lists, which the flag
 * does not touch.
 */
const EDITOR_WORKTREES = [
  String.raw`${ROOT_DIR_PATTERN}[/\\]\.claude[/\\]worktrees[/\\]`,
  String.raw`${ROOT_DIR_PATTERN}[/\\]\.kilo[/\\]`,
]

const asyncConfig = createJestConfig(customJestConfig)

module.exports = async () => {
  const config = await asyncConfig()
  return {
    ...config,
    // `ai` and its ESM-only dependencies are imported by the tests --
    // scripture-schema.test.ts pulls in zodSchema to assert the JSON Schema the
    // model actually receives. They belong here rather than in next.config.js
    // transpilePackages, because the production bundler has no reason to care
    // what the tests import.
    //
    // next/jest GENERATES these patterns from transpilePackages, so this
    // extends what it produced rather than replacing it. Replacing it silently
    // dropped @auth/prisma-adapter and geist, and three integration suites
    // stopped running while the run still reported every test passing -- the
    // tests were simply never collected.
    transformIgnorePatterns: (config.transformIgnorePatterns ?? []).map((pattern) =>
      pattern.includes('/node_modules/')
        ? pattern.replace('(?!(', `(?!(${TEST_ONLY_ESM.join('|')}|`)
        : pattern
    ),
    // .kilo/worktrees/ holds full checkouts of this repository made by the
    // Kilo Code editor extension. Collected, every suite in them ran a second
    // time against a second copy of the code (about 145 duplicate suites), and
    // their package.json files collide with ours in the module map. Appended
    // to what next/jest generated, never in place of it, for the reason given
    // above transformIgnorePatterns.
    testPathIgnorePatterns: [...(config.testPathIgnorePatterns ?? []), ...EDITOR_WORKTREES],
    modulePathIgnorePatterns: [...(config.modulePathIgnorePatterns ?? []), ...EDITOR_WORKTREES],
    watchPathIgnorePatterns: [...(config.watchPathIgnorePatterns ?? []), ...EDITOR_WORKTREES],
  }
}
