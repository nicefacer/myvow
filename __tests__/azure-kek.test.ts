/**
 * Verifies the Azure provider's REQUEST SHAPE only. The @azure SDK is mocked;
 * no network call is made and no live vault is required -- this repo has no
 * Azure credentials.
 */
const wrapKey = jest.fn(async () => ({ result: Buffer.from('wrapped-bytes') }))
const unwrapKey = jest.fn(async () => ({ result: Buffer.from('0'.repeat(32)) }))

jest.mock('@azure/keyvault-keys', () => ({
  CryptographyClient: jest.fn().mockImplementation(() => ({ wrapKey, unwrapKey })),
}))
jest.mock('@azure/identity', () => ({
  ClientCertificateCredential: jest.fn().mockImplementation(() => ({})),
}))

import { AzureKekProvider } from '@/lib/crypto/azure-kek'

describe('AzureKekProvider (mocked SDK)', () => {
  const opts = {
    keyId: 'https://kv.vault.azure.net/keys/k/1',
    tenantId: 't',
    clientId: 'c',
    certificatePath: '/tmp/c.pem',
  }

  it('wrapDek asks the vault to wrap with RSA-OAEP-256', async () => {
    const p = new AzureKekProvider(opts)
    await p.wrapDek(Buffer.from('0'.repeat(32)))
    expect(wrapKey).toHaveBeenCalledWith('RSA-OAEP-256', expect.any(Buffer))
  })

  it('unwrapDek asks the vault to unwrap with RSA-OAEP-256', async () => {
    const p = new AzureKekProvider(opts)
    await p.unwrapDek(Buffer.from('wrapped-bytes'))
    expect(unwrapKey).toHaveBeenCalledWith('RSA-OAEP-256', expect.any(Buffer))
  })

  it('keyId is the configured vault key id', () => {
    expect(new AzureKekProvider(opts).keyId).toBe(opts.keyId)
  })
})
