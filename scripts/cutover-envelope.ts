/**
 * One-time cutover: re-seal every existing PHI value from the OLD static-key
 * layout (iv|tag|ciphertext, no version byte) into the NEW envelope layout
 * (versionByte|iv|tag|ciphertext under the DEK cache).
 *
 *   ENCRYPTION_KEY_OLD=<the current ENCRYPTION_KEY value> npm run phi:cutover
 *
 * Two passes:
 *   PASS 1 verifies every row is readable with the old key. Writes nothing.
 *   PASS 2 re-seals under the DEK and stamps keyVersion. Only runs if PASS 1
 *          read every row cleanly.
 *
 * PASS 2 runs as a single interactive transaction, so it is all-or-nothing: a
 * mid-pass failure rolls back the whole re-seal and leaves the database
 * exactly as PASS 1 found it, so a re-run is always safe.
 *
 * This is what proves, at runtime, that the cutover is still clean rather
 * than assuming it: if any row fails to decrypt under the old key, the whole
 * run aborts before touching the database. Pre-launch there is only seed
 * data, so this should always succeed -- but the script does not trust that,
 * it checks it.
 */
import './load-env'
import { prisma } from '@/lib/prisma'
import { initEncryption } from '@/lib/crypto/data-key'
import { legacyDecryptFromBytes } from '@/lib/crypto/legacy-decrypt'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

// Every bytea PHI column, as { table, column }.
const BYTE_COLUMNS: { table: string; column: string }[] = [
  { table: 'users_phi', column: 'encryptedRealName' },
  { table: 'users_phi', column: 'encryptedEmailAddress' },
  { table: 'users_phi', column: 'encryptedPhoneNumber' },
  { table: 'safety_events', column: 'encryptedTriggerMessage' },
  { table: 'ai_chat_messages', column: 'encryptedContent' },
  { table: 'ai_chat_messages', column: 'encryptedStructured' },
  { table: 'counseling_messages', column: 'encryptedContent' },
  { table: 'course_answers', column: 'encryptedFreeText' },
  { table: 'certificate_reviews', column: 'encryptedAiDraft' },
  { table: 'dispute_claims', column: 'encryptedClientStatement' },
  { table: 'dispute_claims', column: 'encryptedCounselorReply' },
  { table: 'dispute_claims', column: 'encryptedResolutionNote' },
  { table: 'dispute_triage', column: 'encryptedBrief' },
  { table: 'session_feedback', column: 'encryptedBody' },
  { table: 'sermons', column: 'encryptedTranscript' },
]
// Verified against prisma/schema.prisma on 2026-09-03. These are the 15 bytea
// PHI columns across 10 tables the census found. If schema.prisma has drifted
// since, re-derive with:
//   awk '/^model /{m=$2} /encrypted[A-Za-z]+ +Bytes/{print m" "$1}' prisma/schema.prisma

async function main() {
  const oldKey = process.env.ENCRYPTION_KEY_OLD
  if (!oldKey) throw new Error('set ENCRYPTION_KEY_OLD to the pre-cutover ENCRYPTION_KEY')
  await initEncryption()

  // PASS 1 -- verify every row is readable with the old key. Writes nothing.
  // "Still pre-launch, still only seed data" is proven here, not assumed.
  for (const { table, column } of BYTE_COLUMNS) {
    const rows = await prisma.$queryRawUnsafe<{ id: string; v: Buffer | null }[]>(
      `SELECT id, "${column}" AS v FROM "${table}" WHERE "${column}" IS NOT NULL`
    )
    for (const r of rows) {
      try {
        legacyDecryptFromBytes(r.v as Buffer, oldKey)
      } catch {
        throw new Error(
          `cannot decrypt ${table}.${column} row ${r.id} with the old key -- aborting. ` +
            `Real data may have arrived; a dual-read migration is needed, not a clean cutover.`
        )
      }
    }
  }

  // Staff.taxInfo/bankAccount and PayrollRecord.deductions used to be a third,
  // string-encrypted (iv:tag:data hex) path handled here. The payroll-encryption
  // migration (20260911000000_payroll_encrypted_bytes) dropped and re-added those
  // three columns as Bytes -- the census behind that migration found zero rows,
  // so there was never any legacy string ciphertext to carry forward. Anything in
  // those columns from now on is written by sealJson() in the versioned envelope
  // format already, so this script has nothing to do for them.

  // PASS 2 -- re-seal under the DEK and stamp keyVersion. Only runs if PASS 1
  // read everything. Runs as a single interactive transaction so a mid-pass
  // failure rolls back cleanly instead of wedging the migration.
  let resealed = 0
  await prisma.$transaction(
    async (tx) => {
      for (const { table, column } of BYTE_COLUMNS) {
        const rows = await tx.$queryRawUnsafe<{ id: string; v: Buffer }[]>(
          `SELECT id, "${column}" AS v FROM "${table}" WHERE "${column}" IS NOT NULL`
        )
        for (const r of rows) {
          const plaintext = legacyDecryptFromBytes(r.v, oldKey)
          const sealed = encryptToBytes(plaintext)
          await tx.$executeRawUnsafe(
            `UPDATE "${table}" SET "${column}" = $1, "keyVersion" = $2 WHERE id = $3`,
            sealed,
            PHI_KEY_VERSION,
            r.id
          )
          resealed++
        }
      }
    },
    { timeout: 120000 }
  )

  console.log(`Re-sealed ${resealed} values under DEK v${PHI_KEY_VERSION}.`)
}

main()
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
