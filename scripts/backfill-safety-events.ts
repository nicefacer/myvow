/**
 * Seals existing safety_events.triggerMessage values and resolves userId to
 * the pseudonymous subjectId.
 *
 * The PHI cutover sealed ai_chat_messages and missed this table, so the
 * sentence that trips the crisis pipeline -- "he hit me last night" -- has
 * been sitting in cleartext next to a user id. This closes that.
 *
 * Idempotent and resumable: rows already carrying ciphertext are skipped, so
 * re-running after an interruption costs nothing. Dry-run by default.
 *
 *   npm run safety:backfill              # report only
 *   npm run safety:backfill -- --commit  # write
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { encryptToBytes, PHI_KEY_VERSION } from '../src/lib/encryption'
import { initEncryption } from '@/lib/crypto/data-key'

const prisma = new PrismaClient()
const COMMIT = process.argv.includes('--commit')
const BATCH = 200

async function main() {
  await initEncryption()
  if (!process.env.ENCRYPTION_KEY) {
    throw new Error('ENCRYPTION_KEY is not set; refusing to run')
  }

  console.log(COMMIT ? 'Backfilling safety events (COMMIT)' : 'Dry run — no writes')

  let sealed = 0
  let withoutSubject = 0

  for (;;) {
    const rows = await prisma.safetyEvent.findMany({
      where: { encryptedTriggerMessage: null, triggerMessage: { not: null } },
      select: { id: true, userId: true, triggerMessage: true },
      take: BATCH,
    })
    if (rows.length === 0) break

    for (const row of rows) {
      if (!row.triggerMessage) continue

      const user = await prisma.user.findUnique({
        where: { id: row.userId },
        select: { subjectId: true },
      })
      // Guest and 'dummy-user-id' rows have no user to resolve. They are still
      // sealed; they just carry no subject token.
      if (!user?.subjectId) withoutSubject++

      if (COMMIT) {
        await prisma.safetyEvent.update({
          where: { id: row.id },
          data: {
            encryptedTriggerMessage: encryptToBytes(row.triggerMessage),
            keyVersion: PHI_KEY_VERSION,
            subjectId: user?.subjectId ?? null,
          },
        })
      }
      sealed++
    }

    // A dry run mutates nothing, so the same batch would be selected forever.
    if (!COMMIT) break
  }

  console.log(`sealed: ${sealed}  (${withoutSubject} had no resolvable subject)`)
  if (!COMMIT) {
    console.log('Dry run only — re-run with --commit to write.')
  } else {
    const remaining = await prisma.safetyEvent.count({
      where: { encryptedTriggerMessage: null, triggerMessage: { not: null } },
    })
    console.log(`remaining unsealed: ${remaining}`)
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
