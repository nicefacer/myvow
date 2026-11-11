/**
 * @jest-environment node
 */
const queryRaw = jest.fn()
jest.mock('@/lib/prisma', () => ({ prisma: { $queryRaw: (...args: unknown[]) => queryRaw(...args) } }))

import { GET } from '@/app/api/health/route'

describe('GET /api/health', () => {
  beforeEach(() => queryRaw.mockReset())

  it('answers ok without touching the database', async () => {
    const res = await GET(new Request('http://localhost/api/health'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ status: 'ok' })
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(queryRaw).not.toHaveBeenCalled()
  })

  it('checks the database when asked for a deep check', async () => {
    queryRaw.mockResolvedValue([{ '?column?': 1 }])
    const res = await GET(new Request('http://localhost/api/health?deep=1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ status: 'ok', database: 'ok' })
  })

  it('answers 503 without leaking the error when the database is down', async () => {
    queryRaw.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432'))
    const res = await GET(new Request('http://localhost/api/health?deep=1'))
    expect(res.status).toBe(503)
    const body = JSON.stringify(await res.json())
    expect(body).not.toContain('10.0.0.5')
    expect(body).not.toContain('ECONNREFUSED')
  })
})
