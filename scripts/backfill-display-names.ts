/**
 * Backfill: seed a public `displayName` for existing blog post authors.
 *
 *   npm run displaynames:backfill          # write
 *   npm run displaynames:backfill -- --dry # report only
 *
 * Group C of the PHI plaintext-drop cutover moved public bylines off
 * User.firstName/lastName onto the dedicated, non-PHI User.displayName. New
 * accounts get one at signup; this seeds it for the accounts whose names
 * already appear in public -- the authors of existing blog posts. Comment
 * bylines use the Comment.authorName scalar and need no seeding.
 *
 * Scope is deliberate: only users who have authored a post get a displayName.
 * A member who never went public gets no public name created for them, so this
 * does not turn every account's sealed name into a public one.
 *
 * Reads the sealed identity to seed the name -- a legitimate one-time
 * administrative read, the same as the PHI backfill. Idempotent: users who
 * already have a displayName are skipped, so it is safe to rerun.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { initEncryption } from '@/lib/crypto/data-key'
import { getIdentity } from '@/lib/identity'

const prisma = new PrismaClient()
const dryRun = process.argv.includes('--dry')

async function main() {
  await initEncryption()

  // Distinct authors of blog posts who have no public name yet.
  const authorRows = await prisma.blogPost.findMany({
    select: { authorId: true },
    distinct: ['authorId'],
  })
  const authorIds = authorRows.map((r) => r.authorId)

  const needing = await prisma.user.findMany({
    where: { id: { in: authorIds }, displayName: null },
    select: { id: true },
  })

  let seeded = 0
  for (const { id } of needing) {
    const identity = await getIdentity(id)
    const name = identity ? `${identity.firstName} ${identity.lastName}`.trim() : ''
    if (!name) continue
    if (dryRun) {
      console.log(`[dry run] ${id.slice(0, 8)} -> "${name}"`)
      seeded++
      continue
    }
    await prisma.user.update({ where: { id }, data: { displayName: name } })
    seeded++
  }

  console.log(
    `${dryRun ? '[dry run] ' : ''}post authors: ${authorIds.length}, needed a name: ${needing.length}, seeded: ${seeded}`
  )
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
