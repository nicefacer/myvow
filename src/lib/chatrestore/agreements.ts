import { randomBytes } from 'crypto'
import { agreementSchema, type AGREEMENT_KINDS } from '@/lib/covenant-response-schema'
import { PHI_KEY_VERSION, decryptFromBytes, encryptToBytes } from '@/lib/encryption'

/**
 * Agreements a member makes in conversation, filed with a reference they never
 * see.
 *
 * The owner's rule (2026-11-06): ChatRestore must be aware of what a member
 * agrees to, and every agreement gets a special id so it can be referred to
 * later. The model reports agreements in the turn (rule 11 of the system
 * prompt); this files them.
 *
 * What this is not: a contract in the legal sense. It is a record of what was
 * said and agreed, which is what makes it useful to quote back. Whether any of
 * it binds anyone is a question for counsel, not for this file.
 */

export type AgreementKind = (typeof AGREEMENT_KINDS)[number]

export interface Agreement {
  kind: AgreementKind
  summary: string
}

/** At most this many per turn: a turn claiming more is the model padding, not the member agreeing. */
export const MAX_AGREEMENTS_PER_TURN = 5
const MAX_SUMMARY_LENGTH = 500

// RFC 4648 base32 alphabet. No 0/1/8/9, so a reference read aloud over the
// phone cannot be confused for O/I/B/g.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/**
 * A reference like AGR-K7QD-2MXP-TA4N: 60 bits of randomness, unguessable, and
 * short enough for a staff member to read out. The migration's CHECK
 * constraint pins this exact shape.
 */
export function newAgreementReference(): string {
  const bytes = randomBytes(12)
  let out = ''
  for (let i = 0; i < 12; i++) out += ALPHABET[bytes[i] % 32]
  return `AGR-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`
}

/** The well-formed agreements in a turn, trimmed and capped. Anything malformed is dropped, not repaired. */
export function agreementsFrom(turn: unknown): Agreement[] {
  if (!turn || typeof turn !== 'object') return []
  const raw = (turn as Record<string, unknown>).agreements
  if (!Array.isArray(raw)) return []

  const out: Agreement[] = []
  for (const item of raw) {
    const parsed = agreementSchema.safeParse(item)
    if (!parsed.success) continue
    const summary = parsed.data.summary.trim().slice(0, MAX_SUMMARY_LENGTH)
    if (!summary) continue
    out.push({ kind: parsed.data.kind, summary })
    if (out.length === MAX_AGREEMENTS_PER_TURN) break
  }
  return out
}

/** The slice of a Prisma client this needs, so it can be tested without one. */
export interface AgreementStore {
  conversationAgreement: {
    createMany(args: {
      data: Array<{
        referenceCode: string
        userId: string
        conversationId: string | null
        kind: string
        encryptedSummary: Buffer
        keyVersion: number
      }>
    }): Promise<unknown>
  }
}

/**
 * Seals and files the agreements in a turn. Returns the references, which go
 * to the server log and nowhere near the member.
 */
export async function recordAgreements(input: {
  db: AgreementStore
  userId: string
  conversationId: string | null
  turn: unknown
}): Promise<string[]> {
  const agreements = agreementsFrom(input.turn)
  if (agreements.length === 0) return []

  const rows = agreements.map((a) => ({
    referenceCode: newAgreementReference(),
    userId: input.userId,
    conversationId: input.conversationId,
    kind: a.kind,
    encryptedSummary: encryptToBytes(a.summary),
    keyVersion: PHI_KEY_VERSION,
  }))
  await input.db.conversationAgreement.createMany({ data: rows })
  return rows.map((r) => r.referenceCode)
}

/** Opens a stored agreement's summary. */
export function openAgreementSummary(row: { encryptedSummary: Uint8Array }): string {
  return decryptFromBytes(Buffer.from(row.encryptedSummary))
}
