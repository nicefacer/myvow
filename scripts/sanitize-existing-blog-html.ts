/**
 * Re-sanitizes blog article HTML that was stored before the allow-list existed.
 *
 *   npm run blog:sanitize -- --dry-run     report what would change
 *   npm run blog:sanitize                  write the cleaned HTML back
 *
 * `POST /api/blog` now reduces every article body to the allow-list in
 * src/lib/security/sanitize-html.ts before it is stored. That fixes new
 * posts; it does nothing for rows already in the table, and
 * src/components/blog/live-post-reader.tsx renders those with
 * `dangerouslySetInnerHTML`. Any post created before this change is still
 * whatever its author sent.
 *
 * Idempotent: sanitizing already-clean HTML is a no-op, so this is safe to
 * run repeatedly and safe to run again after a future allow-list change.
 *
 * Reports the title and id of every row it rewrites so the change is
 * reviewable -- a post whose body shrinks a lot is worth a human look, since
 * that is either an attack or an author who relied on markup the allow-list
 * now drops.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { PrismaClient } from '@prisma/client'
import { sanitizeArticleHtml } from '../src/lib/security/sanitize-html'

/** Rows per page. The content column is large, so this stays modest. */
const PAGE_SIZE = 100

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run')
  const prisma = new PrismaClient()

  let scanned = 0
  let changed = 0
  let emptied = 0

  try {
    for (let skip = 0; ; skip += PAGE_SIZE) {
      const posts = await prisma.blogPost.findMany({
        skip,
        take: PAGE_SIZE,
        orderBy: { createdAt: 'asc' },
        select: { id: true, title: true, content: true },
      })
      if (posts.length === 0) break

      for (const post of posts) {
        scanned++
        const clean = sanitizeArticleHtml(post.content)
        if (clean === post.content) continue

        changed++
        const before = post.content?.length ?? 0
        const after = clean.length
        // An article that sanitizes to nothing was ONLY disallowed markup.
        // Left alone rather than blanked: a reader seeing an empty article is
        // a worse outcome than one seeing it unchanged for another hour, and
        // this wants a human decision, not a script's.
        if (!clean.trim()) {
          emptied++
          console.warn(
            `  SKIPPED (sanitizes to empty, needs review): ${post.id} ${JSON.stringify(post.title)}`
          )
          continue
        }

        const shrink = before > 0 ? Math.round(((before - after) / before) * 100) : 0
        console.log(
          `  ${dryRun ? 'would clean' : 'cleaned'}: ${post.id} ${JSON.stringify(post.title)} ` +
            `(${before} -> ${after} chars, -${shrink}%)`
        )

        if (!dryRun) {
          await prisma.blogPost.update({ where: { id: post.id }, data: { content: clean } })
        }
      }
    }

    console.log()
    console.log(`scanned : ${scanned}`)
    console.log(`${dryRun ? 'would change' : 'changed'} : ${changed}`)
    if (emptied > 0) {
      console.log(`skipped : ${emptied} (would sanitize to empty -- review by hand)`)
    }
    if (dryRun && changed > 0) {
      console.log()
      console.log('Dry run: nothing was written. Re-run without --dry-run to apply.')
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
})
