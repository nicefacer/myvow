/**
 * Slice 15a: the group leader application domain. Replaces v1 instant
 * `POST /api/groups` create with a paid (STANDER+) application an admin
 * reviews (src/app/admin/group-applications, Task 3). Pure validation lives
 * here so it is unit-testable without a database; `createGroupApplication`/
 * `listMyApplications` are the only functions here that touch Prisma.
 */
import { z } from 'zod'
import { randomBytes } from 'crypto'
import { prisma } from '@/lib/prisma'
import { ensureGroupConversation } from '@/lib/groups/chat'
import { isValidGroupState, ONLINE_STATE } from '@/lib/groups/us-states'
import {
  PROGRAM_ACTIVITIES,
  GROUP_MODES,
  type ProgramActivity,
  type GroupApplicationMode,
} from '@/lib/groups/constants'

// Re-exported for backward compatibility -- existing callers (the API route,
// tests) import these fixed sets from here. The values themselves live in
// constants.ts, which has no server-only imports, so the client-side
// application form can import them too without pulling in Prisma.
export { PROGRAM_ACTIVITIES, GROUP_MODES }
export type { ProgramActivity, GroupApplicationMode }

/** Thrown by `validateApplicationInput` on any invalid payload. */
export class GroupApplicationValidationError extends Error {
  issues: string[]
  constructor(message: string, issues: string[] = [message]) {
    super(message)
    this.name = 'GroupApplicationValidationError'
    this.issues = issues
  }
}

// addressLine: '' (e.g. an ONLINE submission that sends an empty string
// rather than omitting the field) is normalized to `undefined` BEFORE the
// `.min(1)` check runs, so it is treated as "no address" instead of failing
// validation -- see the fix note on GroupApplicationValidationError usage
// below and the addressLine tests in groups-application-validation.test.ts.
const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim().length === 0 ? undefined : v)

const applicationSchema = z.object({
  groupName: z.string().trim().min(2, 'Group name is required').max(120),
  description: z.string().trim().min(1, 'Description is required').max(2000),
  addressLine: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(200).optional().nullable()),
  // ZIP-5 attestation only -- see the spec's "no member PII" rule.
  zip: z.string().trim().regex(/^\d{5}$/, 'ZIP must be 5 digits'),
  state: z.string().trim().min(1, 'State is required'),
  mode: z.enum(GROUP_MODES),
  meetingSchedule: z.string().trim().min(1, 'Meeting schedule is required').max(200),
  meetingTimezone: z.string().trim().max(80).optional().nullable(),
  // How members reach the leader -- optional, copied to Group.contactInfo on
  // approval. Same empty-string-as-absent normalization as addressLine.
  contactInfo: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(200).optional().nullable()),
  attestedMemberCount: z
    .number()
    .int('Member count must be a whole number')
    .min(5, 'At least 5 attested members are required'),
  // Must be exactly `true` -- false, missing, or any other value is rejected.
  attestationAccepted: z.literal(true),
  programActivities: z
    .array(z.enum(PROGRAM_ACTIVITIES))
    .min(1, 'At least one program activity is required'),
})

export type GroupApplicationInput = z.input<typeof applicationSchema>

export interface ValidatedGroupApplicationInput {
  groupName: string
  description: string
  addressLine: string | null
  zip: string
  state: string
  mode: GroupApplicationMode
  meetingSchedule: string
  meetingTimezone: string | null
  contactInfo: string | null
  attestedMemberCount: number
  attestationAccepted: true
  programActivities: ProgramActivity[]
}

/**
 * Pure validation for a group leader application. Throws
 * `GroupApplicationValidationError` on any failure (zod shape, invalid
 * state, or mode/address consistency); returns a normalized, typed payload
 * on success. Never touches the database.
 */
export function validateApplicationInput(input: unknown): ValidatedGroupApplicationInput {
  const parsed = applicationSchema.safeParse(input)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => i.message)
    throw new GroupApplicationValidationError(issues[0] ?? 'Invalid application', issues)
  }

  const data = parsed.data
  const state = data.state.toUpperCase()
  if (!isValidGroupState(state)) {
    throw new GroupApplicationValidationError('Invalid state')
  }

  const addressLine = data.addressLine && data.addressLine.trim().length > 0 ? data.addressLine.trim() : null

  // State/mode coherence: an in-person (OFFLINE/BOTH) group must sit in a real
  // US state, and an ONLINE group must use the ONLINE bucket.
  if (data.mode === 'ONLINE' && state !== ONLINE_STATE) {
    throw new GroupApplicationValidationError('ONLINE applications must use the ONLINE state')
  }
  if ((data.mode === 'OFFLINE' || data.mode === 'BOTH') && state === ONLINE_STATE) {
    throw new GroupApplicationValidationError('OFFLINE or BOTH applications must use a real US state, not ONLINE')
  }

  if (data.mode === 'ONLINE' && addressLine) {
    throw new GroupApplicationValidationError('ONLINE applications must not include an address')
  }
  if ((data.mode === 'OFFLINE' || data.mode === 'BOTH') && !addressLine) {
    throw new GroupApplicationValidationError('An address is required for OFFLINE or BOTH applications')
  }

  return {
    groupName: data.groupName,
    description: data.description,
    addressLine,
    zip: data.zip,
    state,
    mode: data.mode,
    meetingSchedule: data.meetingSchedule,
    meetingTimezone: data.meetingTimezone && data.meetingTimezone.trim().length > 0 ? data.meetingTimezone.trim() : null,
    contactInfo: data.contactInfo && data.contactInfo.trim().length > 0 ? data.contactInfo.trim() : null,
    attestedMemberCount: data.attestedMemberCount,
    attestationAccepted: true,
    programActivities: data.programActivities,
  }
}

/** Creates a PENDING GroupApplication for `userId` from `input`. Throws GroupApplicationValidationError on invalid input. */
export async function createGroupApplication(userId: string, input: unknown) {
  const data = validateApplicationInput(input)
  return prisma.groupApplication.create({
    data: {
      applicantUserId: userId,
      groupName: data.groupName,
      description: data.description,
      addressLine: data.addressLine,
      zip: data.zip,
      state: data.state,
      mode: data.mode,
      meetingSchedule: data.meetingSchedule,
      meetingTimezone: data.meetingTimezone,
      contactInfo: data.contactInfo,
      attestedMemberCount: data.attestedMemberCount,
      attestationAccepted: data.attestationAccepted,
      programActivities: data.programActivities,
    },
  })
}

/** The caller's own applications, newest first. */
export async function listMyApplications(userId: string) {
  return prisma.groupApplication.findMany({
    where: { applicantUserId: userId },
    orderBy: { createdAt: 'desc' },
  })
}

function generateInviteCode(): string {
  return randomBytes(6).toString('base64url')
}

export interface ApprovalResult {
  /** False when the application was not PENDING (already approved/rejected) -- a guarded no-op. */
  applied: boolean
  application: NonNullable<Awaited<ReturnType<typeof prisma.groupApplication.findUnique>>>
  group: Awaited<ReturnType<typeof prisma.group.findUnique>> | null
}

/**
 * Admin approval (Task 3): compare-and-set the application from PENDING to
 * APPROVED inside one transaction, then create the listed Group (owner =
 * applicant) + an OWNER GroupMembership, and record `createdGroupId`. A
 * second call on an already-processed application is a guarded no-op --
 * the compare-and-set matches zero rows, so no duplicate Group is created.
 */
export async function approveApplication(adminId: string, appId: string): Promise<ApprovalResult> {
  return prisma.$transaction(async (tx) => {
    const claim = await tx.groupApplication.updateMany({
      where: { id: appId, status: 'PENDING' },
      data: { status: 'APPROVED', reviewedByUserId: adminId },
    })

    if (claim.count === 0) {
      const application = await tx.groupApplication.findUnique({ where: { id: appId } })
      if (!application) throw new GroupApplicationNotFoundError(appId)
      return { applied: false, application, group: null }
    }

    const application = await tx.groupApplication.findUniqueOrThrow({ where: { id: appId } })

    const group = await tx.group.create({
      data: {
        name: application.groupName,
        description: application.description,
        createdByUserId: application.applicantUserId,
        inviteCode: generateInviteCode(),
        isListed: true,
        state: application.state,
        zip: application.zip,
        contactInfo: application.contactInfo,
        meetingSchedule: application.meetingSchedule,
        mode: application.mode,
        programActivities: application.programActivities,
      },
    })

    await tx.groupMembership.create({
      data: { groupId: group.id, userId: application.applicantUserId, role: 'OWNER' },
    })

    // Slice 15b: the new group's chat conversation, with the owner in it.
    await ensureGroupConversation(group.id, tx)

    const updated = await tx.groupApplication.update({
      where: { id: appId },
      data: { createdGroupId: group.id },
    })

    return { applied: true, application: updated, group }
  })
}

/**
 * Admin rejection (Task 3): compare-and-set PENDING -> REJECTED with a
 * reviewer + optional note. Same guarded-no-op shape as approve -- rejecting
 * an already-processed application leaves it untouched.
 */
export async function rejectApplication(
  adminId: string,
  appId: string,
  note: string | null
): Promise<{ applied: boolean; application: ApprovalResult['application'] }> {
  const claim = await prisma.groupApplication.updateMany({
    where: { id: appId, status: 'PENDING' },
    data: { status: 'REJECTED', reviewedByUserId: adminId, reviewNote: note },
  })

  const application = await prisma.groupApplication.findUnique({ where: { id: appId } })
  if (!application) throw new GroupApplicationNotFoundError(appId)

  return { applied: claim.count > 0, application }
}

/** Thrown when an admin action targets an application id that does not exist. */
export class GroupApplicationNotFoundError extends Error {
  constructor(appId: string) {
    super(`Group application ${appId} not found`)
    this.name = 'GroupApplicationNotFoundError'
  }
}
