/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { approveApplication, rejectApplication } = require('@/lib/groups/applications')
const { GET: listAdminApplications } = require('@/app/api/admin/group-applications/route')
const { PATCH: patchAdminApplication } = require('@/app/api/admin/group-applications/[id]/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function patchReq(body: unknown) {
  return new Request('http://localhost/api/admin/group-applications/x', {
    method: 'PATCH',
    body: JSON.stringify(body),
  }) as any
}

async function makeUser(role?: 'ADMIN' | 'SUPER_ADMIN') {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `gapr-${suffix}@test.invalid`, firstName: 'Gapr', lastName: 'Test', ...(role ? { role } : {}) },
    select: { id: true, email: true, role: true },
  })
}

function pendingApplicationData(applicantUserId: string, overrides: Record<string, unknown> = {}) {
  return {
    applicantUserId,
    groupName: 'Faithful Hearts',
    description: 'A weekly online Bible study for covenant marriages.',
    addressLine: null,
    zip: '90210',
    state: 'CA',
    mode: 'ONLINE' as const,
    meetingSchedule: 'Tuesdays 7pm',
    meetingTimezone: 'America/Los_Angeles',
    contactInfo: null,
    attestedMemberCount: 6,
    attestationAccepted: true,
    programActivities: ['BIBLE_STUDY', 'PRAYER'],
    ...overrides,
  }
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('approveApplication / rejectApplication (domain)', () => {
  it('approve creates a listed Group with an OWNER membership and directory fields copied, and links the application', async () => {
    const applicant = await makeUser()
    const admin = await makeUser('ADMIN')
    const app = await prisma.groupApplication.create({ data: pendingApplicationData(applicant.id) })

    const result = await approveApplication(admin.id, app.id)
    expect(result.applied).toBe(true)
    expect(result.application.status).toBe('APPROVED')
    expect(result.application.reviewedByUserId).toBe(admin.id)
    expect(result.application.createdGroupId).toBe(result.group?.id)

    const group = result.group!
    expect(group.isListed).toBe(true)
    expect(group.createdByUserId).toBe(applicant.id)
    expect(group.state).toBe('CA')
    expect(group.zip).toBe('90210')
    expect(group.mode).toBe('ONLINE')
    expect(group.meetingSchedule).toBe('Tuesdays 7pm')
    expect(group.programActivities).toEqual(['BIBLE_STUDY', 'PRAYER'])

    const membership = await prisma.groupMembership.findUnique({
      where: { groupId_userId: { groupId: group.id, userId: applicant.id } },
    })
    expect(membership?.role).toBe('OWNER')
  })

  it('approving an application with contactInfo copies it onto the created Group', async () => {
    const applicant = await makeUser()
    const admin = await makeUser('ADMIN')
    const app = await prisma.groupApplication.create({
      data: pendingApplicationData(applicant.id, {
        groupName: 'Group With Contact',
        contactInfo: 'text (555) 010-0100',
      }),
    })

    const result = await approveApplication(admin.id, app.id)
    expect(result.applied).toBe(true)
    expect(result.group?.contactInfo).toBe('text (555) 010-0100')
  })

  it('approving an already-APPROVED application is a guarded no-op (no duplicate group)', async () => {
    const applicant = await makeUser()
    const admin = await makeUser('ADMIN')
    const app = await prisma.groupApplication.create({ data: pendingApplicationData(applicant.id, { groupName: 'Idempotent Group' }) })

    const first = await approveApplication(admin.id, app.id)
    expect(first.applied).toBe(true)
    const groupCountAfterFirst = await prisma.group.count()

    const second = await approveApplication(admin.id, app.id)
    expect(second.applied).toBe(false)
    expect(second.group).toBeNull()
    expect(second.application.createdGroupId).toBe(first.group?.id)

    const groupCountAfterSecond = await prisma.group.count()
    expect(groupCountAfterSecond).toBe(groupCountAfterFirst)
  })

  it('reject sets REJECTED + note and creates no group', async () => {
    const applicant = await makeUser()
    const admin = await makeUser('ADMIN')
    const app = await prisma.groupApplication.create({ data: pendingApplicationData(applicant.id, { groupName: 'Rejected Group' }) })

    const before = await prisma.group.count()
    const result = await rejectApplication(admin.id, app.id, 'Not enough attendees confirmed')
    expect(result.applied).toBe(true)
    expect(result.application.status).toBe('REJECTED')
    expect(result.application.reviewNote).toBe('Not enough attendees confirmed')
    expect(result.application.reviewedByUserId).toBe(admin.id)
    expect(result.application.createdGroupId).toBeNull()

    const after = await prisma.group.count()
    expect(after).toBe(before)
  })

  it('rejecting an already-REJECTED application is a guarded no-op', async () => {
    const applicant = await makeUser()
    const admin = await makeUser('ADMIN')
    const app = await prisma.groupApplication.create({ data: pendingApplicationData(applicant.id, { groupName: 'Twice Rejected' }) })

    await rejectApplication(admin.id, app.id, 'first note')
    const second = await rejectApplication(admin.id, app.id, 'second note')
    expect(second.applied).toBe(false)
    expect(second.application.reviewNote).toBe('first note')
  })
})

describe('Admin group-applications routes', () => {
  it('GET is 403 for a non-admin', async () => {
    const member = await makeUser()
    currentSession = { user: { id: member.id, email: member.email } }
    const res = await listAdminApplications()
    expect(res.status).toBe(403)
  })

  it('GET lists applications with applicant info for an admin', async () => {
    const applicant = await makeUser()
    const admin = await makeUser('ADMIN')
    await prisma.groupApplication.create({ data: pendingApplicationData(applicant.id, { groupName: 'Listed For Admin' }) })
    currentSession = { user: { id: admin.id, email: admin.email } }

    const res = await listAdminApplications()
    expect(res.status).toBe(200)
    const { applications } = await res.json()
    expect(applications.some((a: any) => a.groupName === 'Listed For Admin')).toBe(true)
    const found = applications.find((a: any) => a.groupName === 'Listed For Admin')
    expect(found.applicant.id).toBe(applicant.id)
  })

  it('PATCH approve is 403 for a non-admin', async () => {
    const applicant = await makeUser()
    const member = await makeUser()
    const app = await prisma.groupApplication.create({ data: pendingApplicationData(applicant.id, { groupName: 'Guarded From Member' }) })
    currentSession = { user: { id: member.id, email: member.email } }

    const res = await patchAdminApplication(patchReq({ action: 'approve' }), { params: Promise.resolve({ id: app.id }) })
    expect(res.status).toBe(403)

    const row = await prisma.groupApplication.findUnique({ where: { id: app.id } })
    expect(row?.status).toBe('PENDING')
  })

  it('PATCH approve is 404 for a missing application', async () => {
    const admin = await makeUser('ADMIN')
    currentSession = { user: { id: admin.id, email: admin.email } }
    const res = await patchAdminApplication(patchReq({ action: 'approve' }), { params: Promise.resolve({ id: 'does-not-exist' }) })
    expect(res.status).toBe(404)
  })

  it('PATCH approve creates the group and returns it', async () => {
    const applicant = await makeUser()
    const admin = await makeUser('ADMIN')
    const app = await prisma.groupApplication.create({ data: pendingApplicationData(applicant.id, { groupName: 'Approved Via Route' }) })
    currentSession = { user: { id: admin.id, email: admin.email } }

    const res = await patchAdminApplication(patchReq({ action: 'approve' }), { params: Promise.resolve({ id: app.id }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.application.status).toBe('APPROVED')
    expect(body.group.name).toBe('Approved Via Route')
    expect(body.group.isListed).toBe(true)
  })

  it('PATCH reject with a note sets REJECTED and returns no group', async () => {
    const applicant = await makeUser()
    const admin = await makeUser('ADMIN')
    const app = await prisma.groupApplication.create({ data: pendingApplicationData(applicant.id, { groupName: 'Rejected Via Route' }) })
    currentSession = { user: { id: admin.id, email: admin.email } }

    const res = await patchAdminApplication(patchReq({ action: 'reject', note: 'Too few confirmed attendees' }), {
      params: Promise.resolve({ id: app.id }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.application.status).toBe('REJECTED')
    expect(body.application.reviewNote).toBe('Too few confirmed attendees')

    const group = await prisma.group.findFirst({ where: { name: 'Rejected Via Route' } })
    expect(group).toBeNull()
  })
})
