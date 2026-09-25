import type { KekProvider } from '@/lib/crypto/kek-provider'

/**
 * Azure Key Vault KEK provider.
 *
 * NOT VERIFIED against a live vault -- this repo has no Azure credentials and
 * nothing deploys until the Contabo host and the Entra service principal exist
 * (Spec 3). Written now so the drop-in is real: selecting it is a one-env-var
 * change (PHI_KEK_PROVIDER=azure). Its test mocks the SDK and checks request
 * shape only.
 *
 * Auth is a service principal with a client certificate, not Managed Identity:
 * the application runs on Contabo, outside Azure, where Managed Identity is not
 * available. The vault key is RSA; RSA-OAEP-256 wraps the 32-byte DEK, well
 * within RSA's payload limit.
 *
 * @azure/* is imported dynamically so these packages never load when the env
 * provider is selected.
 */
export interface AzureKekOptions {
  /** Full versioned key identifier, e.g. https://<vault>.vault.azure.net/keys/<name>/<version> */
  keyId: string
  tenantId: string
  clientId: string
  certificatePath: string
}

const WRAP_ALG = 'RSA-OAEP-256'

export class AzureKekProvider implements KekProvider {
  readonly keyId: string
  private readonly opts: AzureKekOptions

  constructor(opts: AzureKekOptions) {
    this.opts = opts
    this.keyId = opts.keyId
  }

  private async client() {
    const { CryptographyClient } = await import('@azure/keyvault-keys')
    const { ClientCertificateCredential } = await import('@azure/identity')
    const credential = new ClientCertificateCredential(
      this.opts.tenantId,
      this.opts.clientId,
      this.opts.certificatePath
    )
    return new CryptographyClient(this.opts.keyId, credential)
  }

  async wrapDek(dek: Buffer): Promise<Buffer> {
    const res = await (await this.client()).wrapKey(WRAP_ALG as any, dek)
    return Buffer.from(res.result)
  }

  async unwrapDek(wrapped: Buffer): Promise<Buffer> {
    const res = await (await this.client()).unwrapKey(WRAP_ALG as any, wrapped)
    return Buffer.from(res.result)
  }
}

/** Builds the Azure provider from PHI_KEK_* env vars. Throws if any is missing. */
export function loadAzureKek(): AzureKekProvider {
  const keyId = process.env.PHI_KEK_AZURE_KEY_ID
  const tenantId = process.env.AZURE_TENANT_ID
  const clientId = process.env.AZURE_CLIENT_ID
  const certificatePath = process.env.AZURE_CLIENT_CERTIFICATE_PATH
  if (!keyId || !tenantId || !clientId || !certificatePath) {
    throw new Error(
      'Azure KEK requires PHI_KEK_AZURE_KEY_ID, AZURE_TENANT_ID, AZURE_CLIENT_ID and AZURE_CLIENT_CERTIFICATE_PATH'
    )
  }
  return new AzureKekProvider({ keyId, tenantId, clientId, certificatePath })
}
