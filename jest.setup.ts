import '@testing-library/jest-dom'

// jsdom (the default testEnvironment) does not implement the fetch API, but
// `next/server` reads `Request`/`Response`/`Headers` off the global object at
// module-load time -- so importing any route handler module under jsdom
// throws `ReferenceError: Request is not defined` before a single test runs.
// Polyfill from undici (already vendored as a Next.js dependency) rather than
// switching affected test files to the node environment.
if (typeof (globalThis as any).TextEncoder === 'undefined') {
  const { TextEncoder, TextDecoder } = require('util')
  Object.assign(globalThis, { TextEncoder, TextDecoder })
}
if (typeof (globalThis as any).ReadableStream === 'undefined') {
  const { ReadableStream, WritableStream, TransformStream } = require('stream/web')
  Object.assign(globalThis, { ReadableStream, WritableStream, TransformStream })
}
if (typeof (globalThis as any).MessagePort === 'undefined') {
  const { MessageChannel, MessagePort } = require('worker_threads')
  Object.assign(globalThis, { MessageChannel, MessagePort })
}
if (typeof (globalThis as any).Request === 'undefined') {
  const { Request, Response, Headers, fetch } = require('undici')
  Object.assign(globalThis, { Request, Response, Headers, fetch })
}

// Throwaway keys so the crypto helpers are exercisable in tests. `||=` so a
// real key in the environment is never overridden.
process.env.ENCRYPTION_KEY ||= '0'.repeat(64)
process.env.BLIND_INDEX_KEY ||= '1'.repeat(64)

// PHI envelope encryption: a fixed test KEK and a freshly wrapped test DEK, so
// every suite runs against a live cache exactly as production does after boot.
process.env.PHI_KEK ||= '4'.repeat(64)
process.env.PHI_KEK_PROVIDER ||= 'env'

beforeAll(async () => {
  const crypto = require('crypto')
  const { EnvKekProvider } = require('@/lib/crypto/env-kek')
  const { initEncryption, isInitialized } = require('@/lib/crypto/data-key')
  if (!process.env.WRAPPED_DEK) {
    const wrapped = await new EnvKekProvider(process.env.PHI_KEK).wrapDek(crypto.randomBytes(32))
    process.env.WRAPPED_DEK = Buffer.from(
      JSON.stringify({ activeVersion: 2, keys: { '2': wrapped.toString('base64') } })
    ).toString('base64')
  }
  if (!isInitialized()) await initEncryption()
})
