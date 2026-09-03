import type { KekProvider } from '@/lib/crypto/kek-provider'
import { loadEnvKek } from '@/lib/crypto/env-kek'

/**
 * Chooses the KEK provider from PHI_KEK_PROVIDER (default 'env').
 *
 * The one place in the codebase that names Azure, so switching to the vault is
 * a single env-var change with no code edit. The azure branch imports its
 * module lazily so the @azure packages never load when env is selected.
 */
export function selectKekProvider(): KekProvider {
  const which = process.env.PHI_KEK_PROVIDER ?? 'env'
  if (which === 'env') return loadEnvKek()
  if (which === 'azure') {
    // Lazy so @azure/* is not pulled into the default (env) runtime.
    const { loadAzureKek } = require('@/lib/crypto/azure-kek') as typeof import('@/lib/crypto/azure-kek')
    return loadAzureKek()
  }
  throw new Error(`PHI_KEK_PROVIDER must be 'env' or 'azure'; got '${which}'`)
}
