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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniqueSuffix() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function makeUser() {
  const suffix = uniqueSuffix()
  return prisma.user.create({
    data: { email: `group-schema-${suffix}@test.invalid`, firstName: 'Grp', lastName: 'Schema' },
    select: { id: true, email: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('GroupApplication schema (Slice 15a)', () => {
  it('creates a full application row and reads it back', async () => {
    const applicant = await makeUser()

    const created = await prisma.groupApplication.create({
      data: {
        applicantUserId: applicant.id,
        groupName: `Men of Faith ${uniqueSuffix()}`,
        description: 'A weekly gathering for prayer and accountability.',
        addressLine: '123 Main St',
        zip: '90001',
        state: 'CA',
        mode: 'OFFLINE',
        meetingSchedule: 'Tuesdays 7pm',
        meetingTimezone: 'America/Los_Angeles',
        attestedMemberCount: 8,
        attestationAccepted: true,
        programActivities: ['BIBLE_STUDY', 'PRAYER'],
      },
    })

    expect(created.status).toBe('PENDING')
    expect(created.createdGroupId).toBeNull()
    expect(created.reviewedByUserId).toBeNull()

    const found = await prisma.groupApplication.findUniqueOrThrow({ where: { id: created.id } })
    expect(found.groupName).toBe(created.groupName)
    expect(found.state).toBe('CA')
    expect(found.mode).toBe('OFFLINE')
    expect(found.attestedMemberCount).toBe(8)
    expect(found.attestationAccepted).toBe(true)
    expect(found.programActivities).toEqual(['BIBLE_STUDY', 'PRAYER'])
  })

  it('accepts an ONLINE application with no address line', async () => {
    const applicant = await makeUser()

    const created = await prisma.groupApplication.create({
      data: {
        applicantUserId: applicant.id,
        groupName: `Online Circle ${uniqueSuffix()}`,
        description: 'An online-only fellowship.',
        addressLine: null,
        zip: '00000',
        state: 'ONLINE',
        mode: 'ONLINE',
        meetingSchedule: 'Sundays 6pm',
        meetingTimezone: null,
        attestedMemberCount: 5,
        attestationAccepted: true,
        programActivities: ['PRAISE'],
      },
    })

    expect(created.addressLine).toBeNull()
    expect(created.state).toBe('ONLINE')
  })

  it('rejects an attested member count below 5 via the database CHECK constraint', async () => {
    const applicant = await makeUser()

    await expect(
      prisma.groupApplication.create({
        data: {
          applicantUserId: applicant.id,
          groupName: `Too Small ${uniqueSuffix()}`,
          description: 'Should be rejected.',
          zip: '90001',
          state: 'CA',
          mode: 'OFFLINE',
          meetingSchedule: 'Fridays 7pm',
          attestedMemberCount: 4,
          attestationAccepted: true,
          programActivities: ['PRAYER'],
        },
      })
    ).rejects.toThrow()
  })

  it('records reviewer and note when set (approval/rejection shape)', async () => {
    const applicant = await makeUser()
    const admin = await makeUser()

    const application = await prisma.groupApplication.create({
      data: {
        applicantUserId: applicant.id,
        groupName: `Reviewed Group ${uniqueSuffix()}`,
        description: 'Pending review.',
        zip: '10001',
        state: 'NY',
        mode: 'BOTH',
        meetingSchedule: 'Wednesdays 7pm',
        attestedMemberCount: 6,
        attestationAccepted: true,
        programActivities: ['COUNSELLING', 'SHOW_OF_LOVE'],
      },
    })

    const rejected = await prisma.groupApplication.update({
      where: { id: application.id },
      data: {
        status: 'REJECTED',
        reviewedByUserId: admin.id,
        reviewNote: 'Needs a clearer meeting schedule.',
      },
    })

    expect(rejected.status).toBe('REJECTED')
    expect(rejected.reviewedByUserId).toBe(admin.id)
    expect(rejected.reviewNote).toBe('Needs a clearer meeting schedule.')
  })
})

describe('Group directory columns (Slice 15a)', () => {
  it('creates a Group with the new directory columns populated', async () => {
    const owner = await makeUser()

    const group = await prisma.group.create({
      data: {
        name: `Directory Group ${uniqueSuffix()}`,
        description: 'A listed group with directory metadata.',
        createdByUserId: owner.id,
        inviteCode: `INV-${uniqueSuffix()}`,
        isPrivate: false,
        isListed: true,
        state: 'TX',
        zip: '75001',
        contactInfo: 'leader@example.com',
        meetingSchedule: 'Thursdays 7pm',
        mode: 'BOTH',
        programActivities: ['BIBLE_STUDY', 'SHOW_OF_LOVE'],
      },
    })

    expect(group.state).toBe('TX')
    expect(group.zip).toBe('75001')
    expect(group.contactInfo).toBe('leader@example.com')
    expect(group.meetingSchedule).toBe('Thursdays 7pm')
    expect(group.mode).toBe('BOTH')
    expect(group.programActivities).toEqual(['BIBLE_STUDY', 'SHOW_OF_LOVE'])
  })

  it('still allows a Group with no directory columns set (backward compatible)', async () => {
    const owner = await makeUser()

    const group = await prisma.group.create({
      data: {
        name: `Legacy Group ${uniqueSuffix()}`,
        createdByUserId: owner.id,
        inviteCode: `INV-${uniqueSuffix()}`,
      },
    })

    expect(group.state).toBeNull()
    expect(group.zip).toBeNull()
    expect(group.mode).toBeNull()
    expect(group.programActivities).toEqual([])
  })
})
