/**
 * Repository for coach-uploaded certifications and awards ("My Trainings").
 *
 * Everything is scoped to the coach who owns the profile. Credentials are
 * self-reported: `verified` is never written here (only an admin flips it), so a
 * coach can never mark their own claim verified.
 */

import { prisma } from '@/lib/prisma'
import type { CoachCredential, CoachCredentialKind } from '@prisma/client'

export class CredentialError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'CredentialError'
  }
}

/** The coach profile owned by a user, or null. */
export async function resolveProfile(userId: string): Promise<{ id: string } | null> {
  return prisma.coachProfile.findUnique({ where: { userId }, select: { id: true } })
}

export async function listCredentials(profileId: string) {
  return prisma.coachCredential.findMany({
    where: { profileId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    include: { mediaObject: { select: { id: true, contentType: true } } },
  })
}

export interface CredentialInput {
  kind: CoachCredentialKind
  title: string
  issuer?: string | null
  issuedOn?: Date | null
  expiresOn?: Date | null
  referenceId?: string | null
  description?: string | null
  isPublished?: boolean
}

function validate(input: CredentialInput) {
  if (!input.title.trim()) throw new CredentialError(400, 'A credential needs a title.')
  if (input.issuedOn && input.expiresOn && input.expiresOn.getTime() < input.issuedOn.getTime()) {
    throw new CredentialError(400, 'The expiry date cannot be before the issue date.')
  }
}

export async function createCredential(profileId: string, input: CredentialInput): Promise<CoachCredential> {
  validate(input)
  const count = await prisma.coachCredential.count({ where: { profileId } })
  return prisma.coachCredential.create({
    data: {
      profileId,
      kind: input.kind,
      title: input.title.trim(),
      issuer: input.issuer ?? null,
      issuedOn: input.issuedOn ?? null,
      expiresOn: input.expiresOn ?? null,
      referenceId: input.referenceId ?? null,
      description: input.description ?? null,
      isPublished: input.isPublished ?? true,
      sortOrder: count,
    },
  })
}

export async function updateCredential(
  profileId: string,
  credentialId: string,
  input: Partial<CredentialInput>
): Promise<CoachCredential | null> {
  const owned = await prisma.coachCredential.findFirst({
    where: { id: credentialId, profileId },
    select: { id: true, issuedOn: true, expiresOn: true, title: true },
  })
  if (!owned) return null
  // Validate against the merged result so a partial patch cannot break invariants.
  validate({
    kind: 'CERTIFICATION',
    title: input.title ?? owned.title,
    issuedOn: input.issuedOn ?? owned.issuedOn,
    expiresOn: input.expiresOn ?? owned.expiresOn,
  })
  return prisma.coachCredential.update({
    where: { id: credentialId },
    data: {
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.issuer !== undefined ? { issuer: input.issuer } : {}),
      ...(input.issuedOn !== undefined ? { issuedOn: input.issuedOn } : {}),
      ...(input.expiresOn !== undefined ? { expiresOn: input.expiresOn } : {}),
      ...(input.referenceId !== undefined ? { referenceId: input.referenceId } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
    },
  })
}

export async function deleteCredential(profileId: string, credentialId: string): Promise<boolean> {
  const owned = await prisma.coachCredential.findFirst({
    where: { id: credentialId, profileId },
    select: { id: true },
  })
  if (!owned) return false
  await prisma.coachCredential.delete({ where: { id: credentialId } })
  return true
}

/**
 * Attach a completed proof upload. The MediaObject must be READY, owned by the
 * coach, and scoped to this profile — so a coach cannot attach another coach's
 * file or an unfinished upload.
 */
export async function attachProof(
  profileId: string,
  credentialId: string,
  mediaObjectId: string
): Promise<boolean> {
  const owned = await prisma.coachCredential.findFirst({
    where: { id: credentialId, profileId },
    select: { id: true, profile: { select: { userId: true } } },
  })
  if (!owned) return false

  const media = await prisma.mediaObject.findUnique({
    where: { id: mediaObjectId },
    select: { ownerUserId: true, purpose: true, scopeId: true, status: true },
  })
  if (
    !media ||
    media.ownerUserId !== owned.profile.userId ||
    media.scopeId !== profileId ||
    media.purpose !== 'coach-credential-file' ||
    media.status !== 'READY'
  ) {
    throw new CredentialError(400, 'That upload cannot be attached to this credential.')
  }

  await prisma.coachCredential.update({
    where: { id: credentialId },
    data: { mediaObjectId },
  })
  return true
}
