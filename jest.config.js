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
}

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
/** ESM-only packages that only the test suite needs transpiled. */
const TEST_ONLY_ESM = ['ai', '@ai-sdk', '@workflow']

/**
 * Agent- and editor-made worktrees inside the repository; see
 * testPathIgnorePatterns below.
 *
 * `.claude/worktrees/` was missing here even though .gitignore has known
 * about it since it was added. It holds full checkouts the same way `.kilo/`
 * does, so every suite in it was collected a second time against a second
 * copy of the code. The slice-22b1 plan worked around it by passing
 * `--testPathIgnorePatterns "/node_modules/" "\.claude"` on the command line,
 * and a CLI array REPLACES the configured one rather than extending it -- so
 * anyone who passed a shorter list silently re-enabled both worktrees AND
 * dropped next/jest's own generated patterns. Fixing it here means `npm test`
 * is correct with no flags, which is the only version nobody has to remember.
 */
const EDITOR_WORKTREES = ['<rootDir>/.kilo/', '<rootDir>/.claude/worktrees/']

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
