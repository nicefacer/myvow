import crypto from 'crypto'
import { PrismaClient, type ServiceScopeAgreement } from '@prisma/client'

const prisma = new PrismaClient()

/**
 * Content hash of a scope agreement.
 *
 * Snapshotted onto the escrow row at booking so a counselor cannot rewrite
 * what they promised after a client complains about it. Same construction as
 * hashDisclosureBody in src/lib/consent.ts.
 *
 * The separator matters: without it, ("ab", "c") and ("a", "bc") would hash
 * identically, and a counselor could move a promise from the deliverables into
 * the exclusions without the hash moving.
 */
export function hashScope(includedDeliverables: string, exclusions: string): string {
  return crypto
    .createHash('sha256')
    .update(`${includedDeliverables}\n---\n${exclusions}`, 'utf8')
    .digest('hex')
}

/**
 * The scope agreement a client must accept for this service right now, or null
 * if the counselor has not written one.
 *
 * Null is permitted: services predate this feature. A booking without a scope
 * agreement is allowed but recorded as such, and a dispute on one has no
 * written reference to judge against -- which is both the argument for
 * counselors filling them in and something the admin queue flags.
 */
export async function activeScopeFor(serviceId: string): Promise<ServiceScopeAgreement | null> {
  return prisma.serviceScopeAgreement.findFirst({
    where: { serviceId, retiredAt: null, effectiveFrom: { lte: new Date() } },
    orderBy: { version: 'desc' },
  })
}
