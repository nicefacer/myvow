import { FakeGateway } from '@/lib/escrow/gateway'

describe('FakeGateway', () => {
  it('records transfers so tests can assert on them', async () => {
    const gateway = new FakeGateway()
    await gateway.transferToCounselor({
      connectAccountId: 'acct_1',
      amountCents: 16600,
      currency: 'USD',
      escrowId: 'e1',
    })
    expect(gateway.transfers).toEqual([
      { connectAccountId: 'acct_1', amountCents: 16600, escrowId: 'e1' },
    ])
  })

  it('can be told to fail, so the transfer-failure path is testable', async () => {
    const gateway = new FakeGateway()
    gateway.failTransfers = true
    await expect(
      gateway.transferToCounselor({
        connectAccountId: 'acct_1',
        amountCents: 100,
        currency: 'USD',
        escrowId: 'e1',
      })
    ).rejects.toThrow('transfer failed')
  })

  it('records refunds', async () => {
    const gateway = new FakeGateway()
    await gateway.refundToClient({ paymentRef: 'cs_1', amountCents: 5000, escrowId: 'e1' })
    expect(gateway.refunds).toEqual([{ paymentRef: 'cs_1', amountCents: 5000, escrowId: 'e1' }])
  })

  it('returns a checkout url carrying the escrow id', async () => {
    const gateway = new FakeGateway()
    const { checkoutUrl, paymentRef } = await gateway.createCheckout({
      escrowId: 'e42',
      amountCents: 20000,
      currency: 'USD',
      productName: 'Four-session intensive',
      clientEmail: 'client@example.invalid',
      successUrl: 'https://example.invalid/ok',
      cancelUrl: 'https://example.invalid/no',
    })
    expect(checkoutUrl).toContain('e42')
    expect(paymentRef).toContain('e42')
  })
})
