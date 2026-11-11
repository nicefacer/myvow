/**
 * Prints the throwaway environment a CI job needs to boot the app for the
 * e2e and performance stages, as KEY=value lines for $GITHUB_ENV:
 *
 *   npx ts-node --project scripts/tsconfig.json scripts/ci-app-env.ts >> "$GITHUB_ENV"
 *
 * Every value is generated per run and dies with the runner. The keys mirror
 * what jest.setup.ts gives the test suite -- including a data key wrapped by
 * an in-memory KEK, because the app refuses to start without WRAPPED_DEK
 * (src/lib/crypto/data-key.ts) and that refusal is correct in production.
 * Nothing here may ever be reused outside CI.
 */
import crypto from 'crypto'
import { EnvKekProvider } from '../src/lib/crypto/env-kek'

async function main() {
  const hex = () => crypto.randomBytes(32).toString('hex')
  const kek = hex()
  const wrapped = await new EnvKekProvider(kek).wrapDek(crypto.randomBytes(32))
  const env: Record<string, string> = {
    NEXTAUTH_SECRET: hex(),
    AUTH_SECRET: hex(),
    ENCRYPTION_KEY: hex(),
    BLIND_INDEX_KEY: hex(),
    PHI_KEK_PROVIDER: 'env',
    PHI_KEK: kek,
    WRAPPED_DEK: Buffer.from(
      JSON.stringify({ activeVersion: 2, keys: { '2': wrapped.toString('base64') } }),
    ).toString('base64'),
    CRON_SECRET: hex(),
    CAP_SECRET: hex(),
  }
  // Plain KEY=value only: this is appended to $GITHUB_ENV verbatim. The
  // workflow masks each value before it does so.
  for (const [k, v] of Object.entries(env)) console.log(`${k}=${v}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
