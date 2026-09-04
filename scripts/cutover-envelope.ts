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
import { encryptToBytes, encryptData, PHI_KEY_VERSION } from '@/lib/encryption'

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

  // PASS 1 (continued) -- verify the string-path columns are readable too, so
  // a staff/payroll row that cannot be decrypted aborts BEFORE any write,
  // exactly as the byte columns do. These hold bank/tax data; a partial
  // migration here is the worst place for one.
  const staffCheck = await prisma.staff.findMany({ select: { id: true, taxInfo: true, bankAccount: true } })
  for (const s of staffCheck) {
    try {
      if (s.taxInfo) legacyDecryptString(String(s.taxInfo), oldKey)
      if (s.bankAccount) legacyDecryptString(String(s.bankAccount), oldKey)
    } catch {
      throw new Error(
        `cannot decrypt staff ${s.id} string PHI with the old key -- aborting before any write. ` +
          `Real data may have arrived; a dual-read migration is needed, not a clean cutover.`
      )
    }
  }
  const payrollCheck = await prisma.payrollRecord.findMany({ select: { id: true, deductions: true } })
  for (const p of payrollCheck) {
    try {
      if (p.deductions) legacyDecryptString(String(p.deductions), oldKey)
    } catch {
      throw new Error(
        `cannot decrypt payroll ${p.id} deductions with the old key -- aborting before any write. ` +
          `Real data may have arrived; a dual-read migration is needed, not a clean cutover.`
      )
    }
  }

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

      // String-path columns (iv:tag:data hex, no keyVersion column; active
      // generation only). Confirmed against schema.prisma on 2026-09-03: the
      // string-encrypted fields are Staff.taxInfo, Staff.bankAccount (both
      // nullable) and PayrollRecord.deductions (required). If the schema adds
      // another string-encrypted column, add it here before running -- an omitted
      // column keeps its old-key ciphertext and becomes unreadable once the old
      // key is retired.
      const staff = await tx.staff.findMany({
        select: { id: true, taxInfo: true, bankAccount: true },
      })
      for (const s of staff) {
        const data: Record<string, unknown> = {}
        if (s.taxInfo) data.taxInfo = reencryptString(String(s.taxInfo), oldKey)
        if (s.bankAccount) data.bankAccount = reencryptString(String(s.bankAccount), oldKey)
        if (Object.keys(data).length) {
          await tx.staff.update({ where: { id: s.id }, data })
          resealed++
        }
      }

      // PayrollRecord (delegate prisma.payrollRecord, table "payroll").
      const payrolls = await tx.payrollRecord.findMany({ select: { id: true, deductions: true } })
      for (const p of payrolls) {
        if (!p.deductions) continue
        await tx.payrollRecord.update({
          where: { id: p.id },
          data: { deductions: reencryptString(String(p.deductions), oldKey) },
        })
        resealed++
      }
    },
    { timeout: 120000 }
  )

  console.log(`Re-sealed ${resealed} values under DEK v${PHI_KEY_VERSION}.`)
}

// Decrypts a pre-envelope string value (iv:tag:data hex under the static key).
function legacyDecryptString(oldSealed: string, oldKeyHex: string): string {
  const crypto = require('crypto')
  const [ivHex, tagHex, data] = oldSealed.split(':')
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(oldKeyHex, 'hex'), Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  let plain = decipher.update(data, 'hex', 'utf8')
  plain += decipher.final('utf8')
  return plain
}

function reencryptString(oldSealed: string, oldKeyHex: string): string {
  return encryptData(JSON.parse(legacyDecryptString(oldSealed, oldKeyHex)))
}

main()
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
