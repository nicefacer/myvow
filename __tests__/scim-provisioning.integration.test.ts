/**
 * @jest-environment node
 *
 * SCIM 2.0 provisioning end to end, against the real test database.
 *
 * Drives the flow an identity provider runs: authenticate with a church token,
 * create a member, find them by userName, deprovision with PATCH active=false,
 * and re-create. Two properties beyond "it works" are pinned: the tenant
 * boundary (a token provisions only its own church, and a wrong token is 401),
 * and seat enforcement (a provision past the plan is refused, and freeing a
 * seat lets the next one through) -- the reason SCIM shares the seat machinery.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { NextRequest } = require('next/server')
const { createScimToken } = require('@/lib/scim/token')
const Users = require('@/app/api/scim/v2/Users/route')
const UserById = require('@/app/api/scim/v2/Users/[id]/route')
const SPC = require('@/app/api/scim/v2/ServiceProviderConfig/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = Date.now()
const churchIds: string[] = []
const emails: string[] = []

async function makeChurch(limit: number): Promise<string> {
  const church = await prisma.church.create({
    data: { name: `SCIM ${RUN}-${churchIds.length}`, slug: `scim-${RUN}-${churchIds.length}`, maxMemberLicenses: limit },
    select: { id: true },
  })
  churchIds.push(church.id)
  return church.id
}

function req(url: string, token: string | null, init: { method?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/scim+json' }
  if (token) headers.authorization = `Bearer ${token}`
  return new NextRequest(`http://localhost${url}`, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
}

function scimUserBody(email: string, active = true) {
  emails.push(email)
  return {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
    userName: email,
    name: { givenName: 'Test', familyName: 'Member' },
    active,
  }
}

afterAll(async () => {
  await prisma.churchMembership.deleteMany({ where: { churchId: { in: churchIds } } })
  await prisma.scimToken.deleteMany({ where: { churchId: { in: churchIds } } })
  await prisma.user.deleteMany({ where: { email: { in: emails } } })
  await prisma.church.deleteMany({ where: { id: { in: churchIds } } })
  await prisma.$disconnect()
})

describe('authentication and tenant boundary', () => {
  it('refuses a request with no token', async () => {
    const churchId = await makeChurch(10)
    const res = await Users.GET(req('/api/scim/v2/Users', null))
    expect(res.status).toBe(401)
    void churchId
  })

  it('refuses an unknown token', async () => {
    const res = await Users.GET(req('/api/scim/v2/Users', 'myvow_scim_notreal'))
    expect(res.status).toBe(401)
  })

  it('refuses a revoked token', async () => {
    const churchId = await makeChurch(10)
    const { id, secret } = await createScimToken(churchId, 'to be revoked')
    await prisma.scimToken.update({ where: { id }, data: { revokedAt: new Date() } })
    expect((await Users.GET(req('/api/scim/v2/Users', secret))).status).toBe(401)
  })

  it('a token only ever sees its own church', async () => {
    const churchA = await makeChurch(10)
    const churchB = await makeChurch(10)
    const { secret: tokenA } = await createScimToken(churchA, 'A')
    // Provision someone into B directly, then confirm A's token cannot see them.
    const { secret: tokenB } = await createScimToken(churchB, 'B')
    await Users.POST(req('/api/scim/v2/Users', tokenB, { method: 'POST', body: scimUserBody(`b-${RUN}@x.test`) }))

    const res = await Users.GET(req(`/api/scim/v2/Users?filter=${encodeURIComponent(`userName eq "b-${RUN}@x.test"`)}`, tokenA))
    const body = await res.json()
    expect(body.totalResults).toBe(0)
  })
})

describe('the provisioning lifecycle', () => {
  it('creates, finds by userName, patches inactive, and re-creates', async () => {
    const churchId = await makeChurch(10)
    const { secret } = await createScimToken(churchId, 'lifecycle')
    const email = `life-${RUN}@x.test`

    // Create.
    const created = await Users.POST(req('/api/scim/v2/Users', secret, { method: 'POST', body: scimUserBody(email) }))
    expect(created.status).toBe(201)
    const createdBody = await created.json()
    expect(createdBody.userName).toBe(email)
    expect(createdBody.active).toBe(true)
    const id = createdBody.id

    // Find by userName (Entra's existence check).
    const found = await Users.GET(req(`/api/scim/v2/Users?filter=${encodeURIComponent(`userName eq "${email}"`)}`, secret))
    const foundBody = await found.json()
    expect(foundBody.totalResults).toBe(1)
    expect(foundBody.Resources[0].id).toBe(id)

    // Re-creating the same active user is a uniqueness conflict.
    const again = await Users.POST(req('/api/scim/v2/Users', secret, { method: 'POST', body: scimUserBody(email) }))
    expect(again.status).toBe(409)
    expect((await again.json()).scimType).toBe('uniqueness')

    // Deprovision via PATCH active=false.
    const patched = await UserById.PATCH(
      req(`/api/scim/v2/Users/${id}`, secret, {
        method: 'PATCH',
        body: { schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations: [{ op: 'replace', path: 'active', value: 'False' }] },
      }),
      { params: Promise.resolve({ id }) }
    )
    expect(patched.status).toBe(200)
    expect((await patched.json()).active).toBe(false)

    const membership = await prisma.churchMembership.findFirst({ where: { churchId, user: { email } } })
    expect(membership.status).toBe('REMOVED')
  })

  it('deletes (deprovisions) and returns 204, without deleting the account', async () => {
    const churchId = await makeChurch(10)
    const { secret } = await createScimToken(churchId, 'delete')
    const email = `del-${RUN}@x.test`
    const created = await Users.POST(req('/api/scim/v2/Users', secret, { method: 'POST', body: scimUserBody(email) }))
    const { id } = await created.json()

    const del = await UserById.DELETE(req(`/api/scim/v2/Users/${id}`, secret, { method: 'DELETE' }), {
      params: Promise.resolve({ id }),
    })
    expect(del.status).toBe(204)
    // Membership inactive, but the MyVow account remains.
    expect((await prisma.churchMembership.findFirst({ where: { churchId, user: { email } } })).status).toBe('REMOVED')
    expect(await prisma.user.findUnique({ where: { email } })).not.toBeNull()
  })
})

describe('seat enforcement through SCIM', () => {
  it('refuses a provision past the seat limit, then allows it once a seat is freed', async () => {
    const churchId = await makeChurch(1) // one seat
    const { secret } = await createScimToken(churchId, 'seats')

    const first = await Users.POST(req('/api/scim/v2/Users', secret, { method: 'POST', body: scimUserBody(`seat1-${RUN}@x.test`) }))
    expect(first.status).toBe(201)
    const firstId = (await first.json()).id

    // Second provision has no seat.
    const second = await Users.POST(req('/api/scim/v2/Users', secret, { method: 'POST', body: scimUserBody(`seat2-${RUN}@x.test`) }))
    expect(second.status).toBe(409)
    expect((await second.json()).detail).toMatch(/seat/i)

    // Free the first seat, then the second provision succeeds.
    await UserById.DELETE(req(`/api/scim/v2/Users/${firstId}`, secret, { method: 'DELETE' }), {
      params: Promise.resolve({ id: firstId }),
    })
    const retry = await Users.POST(req('/api/scim/v2/Users', secret, { method: 'POST', body: scimUserBody(`seat2b-${RUN}@x.test`) }))
    expect(retry.status).toBe(201)
  })
})

describe('discovery', () => {
  it('serves ServiceProviderConfig to an authenticated IdP', async () => {
    const churchId = await makeChurch(10)
    const { secret } = await createScimToken(churchId, 'discovery')
    const res = await SPC.GET(req('/api/scim/v2/ServiceProviderConfig', secret))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.patch.supported).toBe(true)
    expect(body.authenticationSchemes[0].type).toBe('oauthbearertoken')
  })
})
