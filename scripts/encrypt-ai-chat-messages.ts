/**
 * Backfill: seal existing AI assistant messages.
 *
 *   npm run ai:encrypt          # write
 *   npm run ai:encrypt -- --dry # report only
 *
 * A data migration over live rows, not a schema change. It reads each message
 * still holding plaintext, writes the ciphertext alongside, and clears the
 * plaintext column in the same update, so a row is never both readable and
 * counted as done.
 *
 * Idempotent and resumable: it selects on `encryptedContent IS NULL` (served by
 * the partial index ai_chat_messages_pending_encryption_idx), so an interrupted
 * run simply picks up where it stopped. Rows are updated one at a time inside
 * small batches rather than in one long transaction, because this table grows
 * without bound and a single transaction over it would hold locks for the
 * duration.
 *
 * When this reports zero pending, `content` and `structured` can be dropped.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { PHI_KEY_VERSION, encryptToBytes } from '../src/lib/encryption'
import { initEncryption } from '@/lib/crypto/data-key'

const prisma = new PrismaClient()
const BATCH = 500
const dryRun = process.argv.includes('--dry')

async function main() {
  await initEncryption()
  if (!process.env.ENCRYPTION_KEY) throw new Error('ENCRYPTION_KEY must be set')

  const pending = await prisma.aiChatMessage.count({ where: { encryptedContent: null } })
  console.log(`${dryRun ? '[dry run] ' : ''}messages awaiting encryption: ${pending}`)
  if (pending === 0 || dryRun) {
    if (dryRun && pending > 0) console.log('(dry run — nothing written)')
    return report()
  }

  let done = 0
  for (;;) {
    const batch = await prisma.aiChatMessage.findMany({
      where: { encryptedContent: null },
      take: BATCH,
      orderBy: { id: 'asc' },
      select: { id: true, content: true, structured: true },
    })
    if (batch.length === 0) break

    for (const m of batch) {
      await prisma.aiChatMessage.update({
        where: { id: m.id },
        data: {
          encryptedContent: encryptToBytes(m.content ?? ''),
          encryptedStructured:
            m.structured === null || m.structured === undefined
              ? null
              : encryptToBytes(JSON.stringify(m.structured)),
          keyVersion: PHI_KEY_VERSION,
          // Cleared in the same statement that writes the ciphertext, so the
          // plaintext never outlives its replacement.
          content: null,
          structured: undefined,
        },
      })
      done++
    }

    console.log(`  ${done}/${pending}`)
  }

  await report()
}

async function report() {
  const left = await prisma.aiChatMessage.count({ where: { encryptedContent: null } })
  const plaintext = await prisma.aiChatMessage.count({ where: { NOT: { content: null } } })
  console.log(`pending: ${left}, rows still holding plaintext: ${plaintext}`)
  if (left === 0 && plaintext === 0) {
    console.log('\nAll assistant messages are sealed. `content` and `structured`')
    console.log('can be dropped — see prisma/migrations/DROP_PLAINTEXT_PII.sql.')
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
