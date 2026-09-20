/**
 * @jest-environment node
 *
 * POST /api/contact against the real test database: the route validates,
 * rate-limits and stores, and never reports success without a row.
 *
 * The /contact form used to call preventDefault(), set a flag, and render
 * "Message Sent!" while the message stayed in the browser. Someone asking for
 * counseling was thanked and never contacted. These are the guarantees that
 * replaced that, and the one that matters most is the last describe block: a
 * 2xx from this route means a row exists.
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
const { POST } = require('@/app/api/contact/route')
const {
  CONTACT_PRIVACY_NOTICE_VERSION,
  DURABLE_LIMIT_PER_EMAIL,
  MAX_MESSAGE_LENGTH,
} = require('@/lib/contact/contact-message')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

/** A fresh client address per request unless one is given, so the per-IP limit stays out of the way. */
let ipSeq = 0
function freshIp(): string {
  ipSeq += 1
  // A proxy hop after the client, as a load balancer would add.
  return `203.0.113.${ipSeq}, 10.0.0.1`
}

function uniqueEmail(): string {
  return `Visitor-${Date.now()}-${Math.random().toString(36).slice(2)}@Example.Test`
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Dana Okafor',
    email: uniqueEmail(),
    subject: 'general',
    message: 'We would like to know whether MyVow supports our congregation.',
    privacyNoticeVersion: CONTACT_PRIVACY_NOTICE_VERSION,
    ...overrides,
  }
}

function jsonRequest(body: unknown, ip = freshIp()) {
  return new NextRequest('http://localhost/api/contact', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

function formRequest(fields: Record<string, string>, ip = freshIp()) {
  return new NextRequest('http://localhost/api/contact', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ip },
    body: new URLSearchParams(fields).toString(),
  })
}

const created: string[] = []

async function rowsFor(email: string) {
  return prisma.contactMessage.findMany({ where: { email: email.trim().toLowerCase() } })
}

afterAll(async () => {
  if (created.length > 0) {
    await prisma.contactMessage.deleteMany({ where: { email: { in: created } } })
  }
  await prisma.$disconnect()
})

/** Sends a valid message and remembers its address for cleanup. */
async function send(overrides: Record<string, unknown> = {}, ip?: string) {
  const body = validBody(overrides)
  created.push(String(body.email).trim().toLowerCase())
  return { res: await POST(jsonRequest(body, ip)), body }
}

describe('POST /api/contact - a stored message', () => {
  it('stores what was sent and reports 201', async () => {
    const { res, body } = await send()
    expect(res.status).toBe(201)
    await expect(res.json()).resolves.toEqual({ ok: true })

    const rows = await rowsFor(String(body.email))
    expect(rows).toHaveLength(1)
    expect(rows[0].name).toBe('Dana Okafor')
    expect(rows[0].subject).toBe('general')
    expect(rows[0].message).toBe(body.message)
    expect(rows[0].privacyNoticeVersion).toBe(CONTACT_PRIVACY_NOTICE_VERSION)
    // Nothing marks a message handled on the way in; an admin has not read it.
    expect(rows[0].handledAt).toBeNull()
  })

  it('lower-cases and trims the address, so the per-address limit cannot be dodged by case', async () => {
    const address = uniqueEmail()
    created.push(address.trim().toLowerCase())
    const res = await POST(jsonRequest(validBody({ email: `  ${address.toUpperCase()}  ` })))
    expect(res.status).toBe(201)
    expect(await rowsFor(address)).toHaveLength(1)
  })

  it('accepts every subject the form offers', async () => {
    /* eslint-disable @typescript-eslint/no-var-requires */
    const { CONTACT_SUBJECTS } = require('@/lib/contact/contact-message')
    /* eslint-enable @typescript-eslint/no-var-requires */
    for (const option of CONTACT_SUBJECTS) {
      const { res } = await send({ subject: option.value })
      expect({ subject: option.value, status: res.status }).toEqual({
        subject: option.value,
        status: 201,
      })
    }
  })
})

describe('POST /api/contact - what it refuses', () => {
  it('rejects a subject the form does not offer', async () => {
    const res = await POST(jsonRequest(validBody({ subject: 'refund-demand' })))
    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toMatchObject({ ok: false, fields: ['subject'] })
  })

  it('rejects a missing message and names the field', async () => {
    const res = await POST(jsonRequest(validBody({ message: '   ' })))
    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toMatchObject({ fields: ['message'] })
  })

  it('rejects an address that is not an address', async () => {
    const res = await POST(jsonRequest(validBody({ email: 'not-an-address' })))
    expect(res.status).toBe(400)
  })

  it('rejects a message longer than the column allows', async () => {
    const res = await POST(jsonRequest(validBody({ message: 'x'.repeat(MAX_MESSAGE_LENGTH + 1) })))
    expect(res.status).toBe(400)
  })

  it('rejects a stale page with 409 rather than storing a notice version nobody read', async () => {
    const res = await POST(jsonRequest(validBody({ privacyNoticeVersion: '2020-01-01.contact.v0' })))
    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ ok: false })
  })

  it('rejects a body that is not JSON without throwing', async () => {
    const res = await POST(jsonRequest('{not json'))
    expect(res.status).toBe(400)
  })

  it('stores nothing for any refused request', async () => {
    const address = uniqueEmail()
    created.push(address.trim().toLowerCase())
    await POST(jsonRequest(validBody({ email: address, subject: 'refund-demand' })))
    await POST(jsonRequest(validBody({ email: address, message: '' })))
    await POST(jsonRequest(validBody({ email: address, privacyNoticeVersion: 'stale' })))
    expect(await rowsFor(address)).toHaveLength(0)
  })
})

describe('POST /api/contact - rate limiting', () => {
  it('refuses a burst from one address once the durable limit is reached', async () => {
    const address = uniqueEmail()
    created.push(address.trim().toLowerCase())

    for (let i = 0; i < DURABLE_LIMIT_PER_EMAIL; i += 1) {
      const res = await POST(jsonRequest(validBody({ email: address })))
      expect({ attempt: i, status: res.status }).toEqual({ attempt: i, status: 201 })
    }

    const overflow = await POST(jsonRequest(validBody({ email: address })))
    expect(overflow.status).toBe(429)
    // The limit refused it; it did not store it and then complain.
    expect(await rowsFor(address)).toHaveLength(DURABLE_LIMIT_PER_EMAIL)
  })

  it('refuses a burst from one client address, before the database is touched', async () => {
    const ip = '203.0.113.250, 10.0.0.1'
    let limited = false
    for (let i = 0; i < 8; i += 1) {
      const { res } = await send({}, ip)
      if (res.status === 429) {
        limited = true
        break
      }
    }
    expect(limited).toBe(true)
  })
})

describe('POST /api/contact - a submission without scripts', () => {
  it('stores a form-encoded post and redirects back with a status word only', async () => {
    const address = uniqueEmail()
    created.push(address.trim().toLowerCase())
    const res = await POST(
      formRequest({
        name: 'Sam Adeyemi',
        email: address,
        subject: 'prayer',
        message: 'Please pray for my marriage.',
        privacyNoticeVersion: CONTACT_PRIVACY_NOTICE_VERSION,
      })
    )

    expect(res.status).toBe(303)
    const location = res.headers.get('location') ?? ''
    expect(location).toContain('/contact?sent=sent')

    // Nothing the sender typed may reach the URL: it would land in server
    // logs, browser history and any referrer header. This is the assertion
    // that matters most in this file.
    expect(location).not.toContain('Sam')
    expect(location).not.toContain('Adeyemi')
    expect(location).not.toContain('marriage')
    expect(location.toLowerCase()).not.toContain(address.split('@')[0].toLowerCase())

    expect(await rowsFor(address)).toHaveLength(1)
  })

  it('redirects with a failure word when the post is invalid, and stores nothing', async () => {
    const address = uniqueEmail()
    created.push(address.trim().toLowerCase())
    const res = await POST(
      formRequest({
        name: '',
        email: address,
        subject: 'general',
        message: 'x',
        privacyNoticeVersion: CONTACT_PRIVACY_NOTICE_VERSION,
      })
    )
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toContain('sent=invalid')
    expect(await rowsFor(address)).toHaveLength(0)
  })
})

describe('POST /api/contact - success is never claimed without a row', () => {
  it('reports an error, not success, when the write fails', async () => {
    // Spied on the client the ROUTE uses, not on recordContactMessage: the
    // compiled module exports are non-configurable, and stubbing the store
    // function would leave the route's own error handling untested anyway.
    // This fails the write where a real outage would.
    /* eslint-disable @typescript-eslint/no-var-requires */
    const { prisma: routePrisma } = require('@/lib/prisma')
    /* eslint-enable @typescript-eslint/no-var-requires */
    const spy = jest
      .spyOn(routePrisma.contactMessage, 'create')
      .mockRejectedValue(Object.assign(new Error('connection lost'), { code: 'P1001' }))
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const res = await POST(jsonRequest(validBody()))
      expect(res.status).toBe(500)
      await expect(res.json()).resolves.toMatchObject({ ok: false })

      // The log records the shape of the failure and nothing the sender typed.
      const logged = JSON.stringify(quiet.mock.calls)
      expect(logged).toContain('P1001')
      expect(logged).not.toContain('Dana Okafor')
      expect(logged).not.toContain('congregation')
    } finally {
      spy.mockRestore()
      quiet.mockRestore()
    }
  })
})
