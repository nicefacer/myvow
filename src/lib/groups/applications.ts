/**
 * Slice 15a: the group leader application domain. Replaces v1 instant
 * `POST /api/groups` create with a paid (STANDER+) application an admin
 * reviews (src/app/admin/group-applications, Task 3). Pure validation lives
 * here so it is unit-testable without a database; `createGroupApplication`/
 * `listMyApplications` are the only functions here that touch Prisma.
 */
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { isValidGroupState } from '@/lib/groups/us-states'

/** The fixed set of program activities a group application may select. */
export const PROGRAM_ACTIVITIES = [
  'BIBLE_STUDY',
  'PRAISE',
  'PRAYER',
  'COUNSELLING',
  'SHOW_OF_LOVE',
] as const

export type ProgramActivity = (typeof PROGRAM_ACTIVITIES)[number]

export const GROUP_MODES = ['ONLINE', 'OFFLINE', 'BOTH'] as const
export type GroupApplicationMode = (typeof GROUP_MODES)[number]

/** Thrown by `validateApplicationInput` on any invalid payload. */
export class GroupApplicationValidationError extends Error {
  issues: string[]
  constructor(message: string, issues: string[] = [message]) {
    super(message)
    this.name = 'GroupApplicationValidationError'
    this.issues = issues
  }
}

const applicationSchema = z.object({
  groupName: z.string().trim().min(2, 'Group name is required').max(120),
  description: z.string().trim().min(1, 'Description is required').max(2000),
  addressLine: z.string().trim().min(1).max(200).optional().nullable(),
  // ZIP-5 attestation only -- see the spec's "no member PII" rule.
  zip: z.string().trim().regex(/^\d{5}$/, 'ZIP must be 5 digits'),
  state: z.string().trim().min(1, 'State is required'),
  mode: z.enum(GROUP_MODES),
  meetingSchedule: z.string().trim().min(1, 'Meeting schedule is required').max(200),
  meetingTimezone: z.string().trim().max(80).optional().nullable(),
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
