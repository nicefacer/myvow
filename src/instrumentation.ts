/**
 * Next.js runs register() once when the server process starts. This is the
 * single place PHI encryption is initialised: the DEK is unwrapped and cached
 * here, before any request can reach a crypto call.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { initEncryption } = await import('@/lib/crypto/data-key')
    await initEncryption()
  }
}
