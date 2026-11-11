/**
 * Publishes the roadmap already in code to the ChatRestore milestones page.
 *
 * The page reads the AiMilestone table and nothing else, and until now only
 * the back office ever wrote to it -- so chatrestore.<host>/milestones was an
 * empty shell behind a password while the roadmap sat in
 * src/lib/roadmap-content.ts and the division registry. The mapping lives in
 * src/lib/ai-milestone-seed.ts and is tested; this script only writes it.
 *
 * It writes two sets: the division delivery record derived from the roadmap,
 * and the planned content pillars from src/lib/content-pillars.ts, which group
 * under their own heading after the releases.
 *
 * The npm script preloads ./load-env (env file + the `@/` alias) with `-r`,
 * so a bare ts-node process finds DATABASE_URL and resolves the import below.
 *
 * Idempotent on title, and an existing row is LEFT ALONE rather than updated.
 * Same reasoning as scripts/seed-courses.ts: a row with this title has most
 * likely been edited in the back office since, and a seed re-run must not
 * quietly overwrite an admin's status, wording or ordering. To take the
 * derived copy again, delete the row there and re-run.
 *
 *   npm run milestones:seed
 */
import { PrismaClient } from '@prisma/client'
import { milestoneSeedRows } from '@/lib/ai-milestone-seed'

const prisma = new PrismaClient()

async function main() {
  const rows = milestoneSeedRows()
  let created = 0
  const kept: string[] = []

  for (const row of rows) {
    const existing = await prisma.aiMilestone.findFirst({
      where: { title: row.title },
      select: { id: true },
    })

    if (existing) {
      kept.push(row.title)
      continue
    }

    await prisma.aiMilestone.create({ data: row })
    created++
  }

  console.log(`${created} milestone(s) created from ${rows.length} in the roadmap and pillar plan`)
  if (kept.length) {
    console.log(`${kept.length} left untouched (already present): ${kept.join(', ')}`)
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
