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
module.exports = createJestConfig(customJestConfig)
