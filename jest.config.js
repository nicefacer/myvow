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
  // negligible. This makes `npm test` match the `--runInBand` we already relied
  // on for a true green.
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
}

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
/** ESM-only packages that only the test suite needs transpiled. */
const TEST_ONLY_ESM = ['ai', '@ai-sdk', '@workflow']

/** Editor-made worktrees inside the repository; see testPathIgnorePatterns below. */
const EDITOR_WORKTREES = ['<rootDir>/.kilo/']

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
