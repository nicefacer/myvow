/**
 * Backfill: seal every account's identity into users_phi.
 *
 *   npm run phi:backfill          # write
 *   npm run phi:backfill -- --dry # report only
 *
 * Idempotent and resumable — reruns skip accounts already sealed, so it is
 * safe to run repeatedly and safe to interrupt. Batched so it does not hold a
 * long transaction or load the whole user table into memory.
 *
 * This is step one of three:
 *   1. this script            -> users_phi is populated
 *   2. dual-read period       -> readers move to src/lib/identity.ts
 *   3. DROP_PLAINTEXT_PII.sql -> the plaintext columns on User go away
 *
 * Until step 3, User still holds plaintext. Running this does not by itself
 * protect anything; it makes step 3 possible.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { PHI_KEY_VERSION, blindIndex, encryptToBytes } from '../src/lib/encryption'
import { initEncryption } from '@/lib/crypto/data-key'

const prisma = new PrismaClient()
const BATCH = 200
const dryRun = process.argv.includes('--dry')

async function main() {
  await initEncryption()
  if (!process.env.ENCRYPTION_KEY || !process.env.BLIND_INDEX_KEY) {
    throw new Error('ENCRYPTION_KEY and BLIND_INDEX_KEY must both be set')
  }

  const total = await prisma.user.count()
  let cursor: string | undefined
  let sealed = 0
  let skipped = 0
  const collisions: string[] = []

  for (;;) {
    const users = await prisma.user.findMany({
      take: BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: 'asc' },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        phi: { select: { id: true } },
      },
    })
    if (users.length === 0) break
    cursor = users[users.length - 1].id

    for (const u of users) {
      if (u.phi) {
        skipped++
        continue
      }

      const email = u.email.trim().toLowerCase()
      const phone = u.phone?.trim() || null
      const fullName = `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim()

      if (dryRun) {
        sealed++
        continue
      }

      try {
        await prisma.userPhi.create({
          data: {
            userId: u.id,
            encryptedRealName: encryptToBytes(fullName),
            encryptedEmailAddress: encryptToBytes(email),
            encryptedPhoneNumber: phone ? encryptToBytes(phone) : null,
            emailHmac: blindIndex(email),
            phoneHmac: phone ? blindIndex(phone) : null,
            keyVersion: PHI_KEY_VERSION,
          },
        })
        sealed++
      } catch (e) {
        // A duplicate emailHmac means two accounts share an email that
        // User.email's uniqueness did not catch — usually differing case or
        // whitespace. Report rather than guess which one is real.
        const msg = e instanceof Error ? e.message : String(e)
        if (msg.includes('emailHmac')) collisions.push(`${u.id} (${email})`)
        else throw e
      }
    }
  }

  console.log(`${dryRun ? '[dry run] ' : ''}users: ${total}, sealed: ${sealed}, already sealed: ${skipped}`)
  if (collisions.length) {
    console.log(`\n${collisions.length} email collision(s) — resolve by hand, these are NOT sealed:`)
    collisions.forEach((c) => console.log('  ' + c))
  }

  const remaining = await prisma.user.count({ where: { phi: { is: null } } })
  console.log(`remaining unsealed: ${remaining}`)
  if (remaining === 0 && !dryRun) {
    console.log('\nAll accounts sealed. The dual-read window can end once every')
    console.log('reader goes through src/lib/identity.ts; then run')
    console.log('prisma/migrations/DROP_PLAINTEXT_PII.sql.')
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
