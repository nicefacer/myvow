/**
 * @jest-environment node
 */
export {}

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

const create = jest.fn(async (_params: any) => ({ url: 'https://checkout.stripe.test/session', id: 'cs_ai_1' }))
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({ checkout: { sessions: { create } } })))

/* eslint-disable @typescript-eslint/no-var-requires */
const { POST } = require('@/app/api/stripe/checkout/route')
/* eslint-enable @typescript-eslint/no-var-requires */

function req(body: unknown) {
  return new Request('http://localhost/api/stripe/checkout', {
    method: 'POST',
    body: JSON.stringify(body),
  }) as any
}

beforeAll(() => {
  process.env.STRIPE_PRICE_STANDER = 'price_stander_test'
  process.env.STRIPE_PRICE_MIRACLE = 'price_miracle_test'
})
beforeEach(() => {
  currentSession = null
  create.mockClear()
})

describe('POST /api/stripe/checkout', () => {
  it('401 when unauthenticated', async () => {
    const res = await POST(req({ tier: 'STANDER' }))
    expect(res.status).toBe(401)
  })

  it('400 for a non-paid tier', async () => {
    currentSession = { user: { id: 'u1', email: 'u@test.invalid' } }
    const res = await POST(req({ tier: 'FREE' }))
    expect(res.status).toBe(400)
  })

  it('creates a subscription session tagged ai_subscription and returns its url', async () => {
    currentSession = { user: { id: 'u1', email: 'u@test.invalid' } }
    const res = await POST(req({ tier: 'STANDER' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.url).toContain('checkout.stripe.test')
    const arg = create.mock.calls[0][0]
    expect(arg.mode).toBe('subscription')
    expect(arg.line_items[0].price).toBe('price_stander_test')
    expect(arg.metadata).toMatchObject({ type: 'ai_subscription', userId: 'u1', tier: 'STANDER' })
    expect(arg.client_reference_id).toBe('u1')
  })
})
