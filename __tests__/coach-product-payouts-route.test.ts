/**
 * @jest-environment node
 */

/**
 * The hourly earning-credit cron route.
 *
 * It runs two independent sweeps: coach-product orders, then course sales.
 * Since the course payout cron was retired (resolution R1) this route is the
 * ONLY thing that credits a course sale, so the two must not be able to take
 * each other down -- one coach-product order that reliably throws would
 * otherwise strand every course coach's earnings, hourly, for ever, visible
 * only as a 500 in the journal.
 *
 * Both sweeps are stubbed here so the route's own isolation is what is under
 * test; the sweeps themselves are covered against a real database in
 * coach-product-orders.integration.test.ts and course-sales.integration.test.ts.
 */
export {}

const mockProducts = jest.fn()
const mockProductStripe = { settledProcessorFee: jest.fn() }
jest.mock('@/lib/coach-products/orders', () => ({
  liveStripe: async () => mockProductStripe,
  runProductOrderSweep: (...a: unknown[]) => mockProducts(...a),
}))
const mockCourses = jest.fn()
const mockCourseStripe = { settledProcessorFee: jest.fn() }
jest.mock('@/lib/course-builder/sales', () => ({
  liveStripe: async () => mockCourseStripe,
  settleDueCourseSales: (...a: unknown[]) => mockCourses(...a),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const route = require('@/app/api/cron/coach-product-payouts/route') as typeof import('@/app/api/cron/coach-product-payouts/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const PRODUCTS = { autoAccepted: 1, examined: 2, transferred: 2, deferred: 0, failed: 0 }
const COURSES = { examined: 3, settled: 3, deferred: 0, failed: 0 }

function call(authorization?: string) {
  return route.POST(
    new Request('http://localhost/api/cron/coach-product-payouts', {
      method: 'POST',
      headers: authorization ? { authorization } : {},
    })
  )
}

const originalSecret = process.env.CRON_SECRET
beforeEach(() => {
  process.env.CRON_SECRET = 'right-secret'
  mockProducts.mockReset().mockResolvedValue(PRODUCTS)
  mockCourses.mockReset().mockResolvedValue(COURSES)
})
afterEach(() => {
  if (originalSecret === undefined) delete process.env.CRON_SECRET
  else process.env.CRON_SECRET = originalSecret
})

describe('POST /api/cron/coach-product-payouts', () => {
  it('refuses a missing or wrong secret and sweeps nothing', async () => {
    expect((await call()).status).toBe(401)
    expect((await call('Bearer wrong-secret')).status).toBe(401)
    expect(mockProducts).not.toHaveBeenCalled()
    expect(mockCourses).not.toHaveBeenCalled()
  })

  it('runs both sweeps and reports each one', async () => {
    const res = await call('Bearer right-secret')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ products: PRODUCTS, courses: COURSES })
  })

  /**
   * The isolation that matters: this route is the only thing crediting course
   * sales, and course earnings have been silently lost in this repository
   * before.
   */
  it('still credits course sales when the product sweep throws', async () => {
    mockProducts.mockRejectedValue(new Error('a defer() update failed'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = await call('Bearer right-secret')

    expect(res.status).toBe(200)
    expect(mockCourses).toHaveBeenCalledTimes(1)
    const body = await res.json()
    expect(body.courses).toEqual(COURSES)
    expect(body.products).toEqual({ failed: true })
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('still reports the product sweep when the course sweep throws', async () => {
    mockCourses.mockRejectedValue(new Error('a transaction timed out'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = await call('Bearer right-secret')

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.products).toEqual(PRODUCTS)
    expect(body.courses).toEqual({ failed: true })
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('answers 500 only when both sweeps fail, so a dead run is still visible', async () => {
    mockProducts.mockRejectedValue(new Error('one'))
    mockCourses.mockRejectedValue(new Error('two'))
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await call('Bearer right-secret')
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('one')
    log.mockRestore()
  })

  it('is POST only and allows five minutes', () => {
    expect(Object.keys(route).filter((k) => /^(GET|PUT|PATCH|DELETE)$/.test(k))).toEqual([])
    expect(route.maxDuration).toBe(300)
  })
})
