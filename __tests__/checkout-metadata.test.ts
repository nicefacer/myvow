import { checkoutMetadata } from '@/lib/escrow/stripe-gateway'
import { PAYMENT_KINDS, type PaymentKind } from '@/lib/escrow/payment-kinds'

describe('checkoutMetadata', () => {
  it('tags a single session with escrowId and the escrow wire type', () => {
    expect(checkoutMetadata('counseling_session', 'esc_1')).toEqual({
      type: 'counseling_escrow',
      escrowId: 'esc_1',
    })
  })

  it('tags a package with purchaseId and the package wire type', () => {
    expect(checkoutMetadata('counseling_package', 'pur_1')).toEqual({
      type: 'counseling_package',
      purchaseId: 'pur_1',
    })
  })

  it('throws for every kind it does not serve, rather than mis-tagging', () => {
    const served: PaymentKind[] = ['counseling_session', 'counseling_package']
    const others = (Object.keys(PAYMENT_KINDS) as PaymentKind[]).filter((k) => !served.includes(k))
    // Guards against a future kind (course, shop, retainer, training) silently
    // acquiring a session's escrowId metadata.
    expect(others.length).toBeGreaterThan(0)
    for (const kind of others) {
      expect(() => checkoutMetadata(kind, 'x')).toThrow(/does not serve payment kind/)
    }
  })
})
