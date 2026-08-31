import '@testing-library/jest-dom'

// Throwaway keys so the crypto helpers are exercisable in tests. `||=` so a
// real key in the environment is never overridden.
process.env.ENCRYPTION_KEY ||= '0'.repeat(64)
process.env.BLIND_INDEX_KEY ||= '1'.repeat(64)
