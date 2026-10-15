/**
 * @jest-environment node
 */

/**
 * Coach credentials (My Trainings) against a real Postgres: owner-scoped CRUD,
 * cross-coach isolation, date validation, proof attachment guards, published
 * public loader. Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const creds = require('@/lib/coach-credentials/credentials') as typeof import('@/lib/coach-credentials/credentials')
const pub = require('@/lib/coach-credentials/public') as typeof import('@/lib/coach-credentials/public')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeCoach(tag: string) {
  const user = await prisma.user.create({
    data: { email: `cred-${tag}-${run}@example.test`, firstName: 'C', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `cred-${tag}-${run}`, displayName: `Coach ${tag}`, title: 'T', about: 'a', isPublished: true },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}

describe('credential CRUD + isolation', () => {
  it('creates, updates and enforces owner isolation', async () => {
    const a = await makeCoach('a')
    const b = await makeCoach('b')

    const c = await creds.createCredential(a.profileId, { kind: 'CERTIFICATION', title: 'Gottman Level 1', issuer: 'Gottman' })
    expect(c.verified).toBe(false)

    // Coach B cannot update or delete A's credential.
    expect(await creds.updateCredential(b.profileId, c.id, { title: 'hijack' })).toBeNull()
    expect(await creds.deleteCredential(b.profileId, c.id)).toBe(false)

    const updated = await creds.updateCredential(a.profileId, c.id, { title: 'Gottman Level 2' })
    expect(updated?.title).toBe('Gottman Level 2')
    // verified is not writable via update input.
    expect(updated?.verified).toBe(false)
  })

  it('rejects a title-less credential and a bad date range', async () => {
    const a = await makeCoach('dates')
    await expect(creds.createCredential(a.profileId, { kind: 'AWARD', title: '  ' })).rejects.toThrow(
      creds.CredentialError
    )
    await expect(
      creds.createCredential(a.profileId, {
        kind: 'CERTIFICATION',
        title: 'X',
        issuedOn: new Date('2020-01-01'),
        expiresOn: new Date('2019-01-01'),
      })
    ).rejects.toThrow(/expiry/)
  })
})

describe('attachProof', () => {
  it('rejects a foreign or incomplete media object', async () => {
    const a = await makeCoach('proof')
    const c = await creds.createCredential(a.profileId, { kind: 'CERTIFICATION', title: 'Cert' })

    // A pending upload owned by the coach but not READY.
    const pending = await prisma.mediaObject.create({
      data: {
        ownerUserId: a.userId,
        purpose: 'coach-credential-file',
        scopeId: a.profileId,
        key: `credentials/${a.profileId}/${crypto.randomUUID()}.pdf`,
        contentType: 'application/pdf',
        sizeBytes: 100,
        originalName: 'cert.pdf',
        status: 'PENDING',
      },
      select: { id: true },
    })
    await expect(creds.attachProof(a.profileId, c.id, pending.id)).rejects.toThrow(creds.CredentialError)

    // A READY upload attaches.
    await prisma.mediaObject.update({ where: { id: pending.id }, data: { status: 'READY' } })
    expect(await creds.attachProof(a.profileId, c.id, pending.id)).toBe(true)
    const row = await prisma.coachCredential.findUnique({ where: { id: c.id }, select: { mediaObjectId: true } })
    expect(row?.mediaObjectId).toBe(pending.id)
  })
})

describe('public loader', () => {
  it('returns only published credentials', async () => {
    const a = await makeCoach('pub')
    const shown = await creds.createCredential(a.profileId, { kind: 'AWARD', title: 'Best Coach 2025', isPublished: true })
    const hidden = await creds.createCredential(a.profileId, { kind: 'CERTIFICATION', title: 'Private cert', isPublished: false })

    const list = await pub.getPublishedCredentials(a.profileId)
    const ids = list.map((c) => c.id)
    expect(ids).toContain(shown.id)
    expect(ids).not.toContain(hidden.id)
  })
})

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})
