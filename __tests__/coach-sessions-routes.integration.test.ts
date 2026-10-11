/**
 * @jest-environment node
 */

/**
 * Session-card CRUD. Before this, coachService.create appeared nowhere in
 * src/, so the Sessions cards on every storefront were SAMPLE_COACHES mock
 * data and no coach could make a real one.
 * Run `npm run test:db:reset` first.
 */
export {}

import { randomUUID } from 'crypto'

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const collection = require('@/app/api/coach/sessions/route') as typeof import('@/app/api/coach/sessions/route')
const item = require('@/app/api/coach/sessions/[serviceId]/route') as typeof import('@/app/api/coach/sessions/[serviceId]/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}
async function makeCoach() {
  n += 1
  const user = await prisma.user.create({
    data: { email: `sess-${n}-${run}@example.test`, firstName: 'C', lastName: `U${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `sess-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a' },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}
function jsonReq(body: unknown, method = 'POST'): Request {
  return new Request('http://coach.localhost/api/coach/sessions', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('POST /api/coach/sessions', () => {
  it('creates the owner three session cards', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)

    // The three cards the owner asked for, which until now were mock data.
    const cards = [
      { title: 'Initial consultation', priceCents: 12000, durationMinutes: 60, durationLabel: null },
      { title: 'Couples intensive', priceCents: 30000, durationMinutes: 180, durationLabel: '3 hours' },
      { title: 'Between-session support', priceCents: 4500, durationMinutes: null, durationLabel: 'Weekly', pricingModel: 'RETAINER' },
    ]
    for (const card of cards) {
      const res = await collection.POST(jsonReq(card))
      expect(res.status).toBe(201)
    }

    const rows = await prisma.coachService.findMany({
      where: { profileId: coach.profileId },
      select: { title: true, priceCents: true, durationLabel: true, isListed: true },
      orderBy: { sortOrder: 'asc' },
    })
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.isListed)).toBe(true)
    expect(rows.find((r) => r.title === 'Between-session support')?.durationLabel).toBe('Weekly')
  })

  it('REGRESSION: rejects a negative price', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await collection.POST(jsonReq({ title: 'Bad', priceCents: -100 }))
    expect(res.status).toBe(400)
  })

  it('REGRESSION: rejects a fractional priceCents', async () => {
    // Minor units are integers; 12000.5 cents is a float that slipped in.
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await collection.POST(jsonReq({ title: 'Bad', priceCents: 12000.5 }))
    expect(res.status).toBe(400)
  })

  it('REGRESSION: rejects SLIDING_SCALE and PACKAGE, which need fields this form does not collect', async () => {
    // SLIDING_SCALE needs min/max bounds and PACKAGE a session count. Accepting
    // them here would store incoherent rows the escrow and booking paths read.
    const coach = await makeCoach()
    actAs(coach.userId)
    for (const pricingModel of ['SLIDING_SCALE', 'PACKAGE']) {
      const res = await collection.POST(jsonReq({ title: 'Bad', priceCents: 100, pricingModel }))
      expect(res.status).toBe(400)
    }
    expect(await prisma.coachService.count({ where: { profileId: coach.profileId } })).toBe(0)
  })

  it('REGRESSION: rejects a malformed currency code', async () => {
    // Intl.NumberFormat throws RangeError on a bad code, which would take down
    // the whole public storefront render for one bad row.
    const coach = await makeCoach()
    actAs(coach.userId)
    for (const currency of ['12!', 'US1', 'US D']) {
      const res = await collection.POST(jsonReq({ title: 'Bad', priceCents: 100, currency }))
      expect(res.status).toBe(400)
    }
    const ok = await collection.POST(jsonReq({ title: 'Fine', priceCents: 100, currency: 'eur' }))
    expect(ok.status).toBe(201)
    expect((await ok.json()).service.currency).toBe('EUR')
  })

  it('403 for a user with no coach profile', async () => {
    const member = await prisma.user.create({
      data: { email: `sessmem-${run}@example.test`, firstName: 'M', lastName: 'M', role: 'MEMBER' },
      select: { id: true },
    })
    actAs(member.id)
    const res = await collection.POST(jsonReq({ title: 'X', priceCents: 100 }))
    expect(res.status).toBe(403)
  })
})

describe('PATCH and DELETE /api/coach/sessions/[serviceId]', () => {
  it('updates the owner card', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Intro', priceCents: 9000 }))).json()

    const res = await item.PATCH(jsonReq({ priceCents: 9500 }, 'PATCH'), {
      params: Promise.resolve({ serviceId: created.service.id }),
    })
    expect(res.status).toBe(200)
    const row = await prisma.coachService.findUnique({
      where: { id: created.service.id },
      select: { priceCents: true },
    })
    expect(row?.priceCents).toBe(9500)
  })

  it('REGRESSION: another coach card is a 404, never a 403', async () => {
    // A 403 would confirm the id exists.
    const victim = await makeCoach()
    actAs(victim.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Private', priceCents: 100 }))).json()

    const attacker = await makeCoach()
    actAs(attacker.userId)
    const res = await item.PATCH(jsonReq({ priceCents: 1 }, 'PATCH'), {
      params: Promise.resolve({ serviceId: created.service.id }),
    })
    expect(res.status).toBe(404)

    const row = await prisma.coachService.findUnique({
      where: { id: created.service.id },
      select: { priceCents: true },
    })
    expect(row?.priceCents).toBe(100)
  })

  it('REGRESSION: PATCH rejects SLIDING_SCALE and a malformed currency', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Intro', priceCents: 9000 }))).json()
    const ctx = { params: Promise.resolve({ serviceId: created.service.id }) }
    expect((await item.PATCH(jsonReq({ pricingModel: 'SLIDING_SCALE' }, 'PATCH'), ctx)).status).toBe(400)
    expect((await item.PATCH(jsonReq({ currency: '12!' }, 'PATCH'), ctx)).status).toBe(400)
  })

  it('REGRESSION: another coach card cannot be deleted, and the response is a 404', async () => {
    const victim = await makeCoach()
    actAs(victim.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Private', priceCents: 100 }))).json()

    const attacker = await makeCoach()
    actAs(attacker.userId)
    const res = await item.DELETE(new Request('http://coach.localhost/api', { method: 'DELETE' }), {
      params: Promise.resolve({ serviceId: created.service.id }),
    })
    expect(res.status).toBe(404)
    expect(await prisma.coachService.count({ where: { id: created.service.id } })).toBe(1)
  })

  it('a service that has bookings is a 409 with a specific message, not a 500', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Sold', priceCents: 100 }))).json()
    const counselor = await prisma.counselor.create({
      data: {
        providerType: 'PASTORAL_COACH',
        firstName: 'C',
        lastName: 'O',
        emailAddress: `sessctr-${run}-${n}@example.test`,
        hourlyRateCents: 100,
      },
      select: { id: true },
    })
    await prisma.retainerSubscription.create({
      data: {
        subjectId: randomUUID(),
        counselorId: counselor.id,
        serviceId: created.service.id,
        monthlyPriceCents: 100,
        currency: 'USD',
        stripeSubscriptionId: `sub_${run}_${n}`,
        consentTermsText: 't',
        consentTermsHash: 'h',
        consentedAt: new Date(),
      },
    })

    const res = await item.DELETE(new Request('http://coach.localhost/api', { method: 'DELETE' }), {
      params: Promise.resolve({ serviceId: created.service.id }),
    })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/bookings/i)
    expect(await prisma.coachService.count({ where: { id: created.service.id } })).toBe(1)
  })

  it('deletes the owner card', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Gone', priceCents: 100 }))).json()

    const res = await item.DELETE(new Request('http://coach.localhost/api', { method: 'DELETE' }), {
      params: Promise.resolve({ serviceId: created.service.id }),
    })
    expect(res.status).toBe(200)
    expect(await prisma.coachService.count({ where: { id: created.service.id } })).toBe(0)
  })
})
