/**
 * Reading the sealed disclosure ledger, and hashing a body against it.
 *
 * Extracted from consent.ts so that consent.ts and baa.ts can both depend on
 * it without depending on each other. The clinical gate in consent.ts has to
 * ask baa.ts whether a counselor has signed, and baa.ts has to ask which
 * agreement is in force -- a cycle, and under Jest a cycle resolves to a
 * half-initialised module whose exports are undefined at the moment the other
 * side reads them. One shared leaf module removes the cycle rather than
 * leaving it to module-evaluation order.
 *
 * consent.ts re-exports both functions, so every existing caller and every
 * `from '@/lib/consent'` import elsewhere is untouched.
 */
import crypto from 'crypto'
import {
  type DisclosureDocument,
  type DisclosureKind,
  type ProviderType,
} from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** SHA-256 of a disclosure body, as stored in `contentHash`. */
export function hashDisclosureBody(body: string): string {
  return crypto.createHash('sha256').update(body, 'utf8').digest('hex')
}

/**
 * The disclosure a user must acknowledge for this provider type right now.
 *
 * Throws when none is active. There is no safe fallback: connecting someone to
 * a counselor without telling them what protections apply is the exact failure
 * this subsystem exists to prevent, so refusing to connect is correct.
 *
 * kind defaults to 'ENGAGEMENT', the per-session disclosure every counseling
 * engagement has always required. The other kinds are one-time HIPAA
 * paperwork (the Notice of Privacy Practices, the Business Associate
 * Agreement) that a member acknowledges once, not per engagement. Callers
 * that fetch a document without pinning the kind would silently accept
 * whichever kind happens to have the highest version for that provider type,
 * which is exactly the ambiguity a discriminator column exists to remove.
 */
export async function activeDisclosureFor(
  providerType: ProviderType,
  kind: DisclosureKind = 'ENGAGEMENT'
): Promise<DisclosureDocument> {
  const doc = await prisma.disclosureDocument.findFirst({
    where: {
      providerType,
      kind,
      retiredAt: null,
      effectiveFrom: { lte: new Date() },
    },
    orderBy: { version: 'desc' },
  })

  if (!doc) {
    throw new Error(
      `No active ${kind} document for ${providerType}. Refusing to open an engagement. Run: npm run disclosures:seed`
    )
  }
  return doc
}
