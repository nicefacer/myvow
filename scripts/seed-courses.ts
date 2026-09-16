/**
 * Seeds one worked example course.
 *
 * Idempotent on slug: an existing course is left alone rather than updated,
 * because editing a course couples are part-way through would move the ground
 * under them.
 *
 *   npm run courses:seed
 */
import './load-env'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

interface SeedQuestion {
  kind: 'OBJECTIVE' | 'REFLECTION'
  prompt: string
  options?: string[]
  correctOptionIndex?: number
  points?: number
}

const COURSE = {
  slug: 'biblical-home-blueprint',
  title: 'Building a Biblical Home Blueprint',
  description:
    'A preparation course for couples approaching marriage: covenant, communication, money, and conflict.',
  singlePriceCents: 3900,
  couplePriceCents: 5900,
  currency: 'USD',
  passMarkBps: 7000,
  modules: [
    {
      title: 'Covenant, not contract',
      bodyMarkdown: `# Covenant, not contract

A contract is an exchange: each party gives something to get something, and
the agreement ends when one side stops delivering. Scripture describes
marriage in different terms — a covenant, which binds because a promise was
made rather than because the other person is currently performing.

This distinction is not merely theological. It changes what you do on the
week when your spouse is difficult to live with.`,
      questions: [
        {
          kind: 'OBJECTIVE',
          prompt: 'What most distinguishes a covenant from a contract?',
          options: [
            'A covenant is written down',
            'A covenant binds because a promise was made, not because of performance',
            'A covenant involves more people',
            'A covenant can be ended more easily',
          ],
          correctOptionIndex: 1,
          points: 1,
        },
        {
          kind: 'REFLECTION',
          prompt:
            'Describe a moment when someone kept a promise to you that they had no obligation to keep. What did it change?',
        },
      ] as SeedQuestion[],
    },
    {
      title: 'Saying the hard thing well',
      bodyMarkdown: `# Saying the hard thing well

Most couples do not lack love. They lack a way of raising a difficult subject
that does not immediately put the other person on trial.

The pattern that works is unglamorous: name the behaviour, name its effect on
you, ask for one specific change. Not "you never help" but "when the kitchen
is still full at ten, I feel like I am running this house alone — could you
take the evening clear-up on weeknights?"`,
      questions: [
        {
          kind: 'OBJECTIVE',
          prompt: 'Which request follows the pattern described?',
          options: [
            'You never think about anyone but yourself',
            'I need you to be more considerate',
            'When plans change without warning I feel side-lined — could you text me before you commit us?',
            'We should communicate better',
          ],
          correctOptionIndex: 2,
          points: 1,
        },
        {
          kind: 'REFLECTION',
          prompt: 'Write out one thing you have been avoiding saying, using the pattern above.',
        },
      ] as SeedQuestion[],
    },
  ],
}

async function main() {
  const existing = await prisma.course.findUnique({ where: { slug: COURSE.slug } })
  if (existing) {
    console.log(`${COURSE.slug} already seeded, leaving it alone`)
    return
  }

  const course = await prisma.course.create({
    data: {
      slug: COURSE.slug,
      title: COURSE.title,
      description: COURSE.description,
      singlePriceCents: COURSE.singlePriceCents,
      couplePriceCents: COURSE.couplePriceCents,
      currency: COURSE.currency,
      passMarkBps: COURSE.passMarkBps,
      isPublished: true,
      // A marriage-preparation course, so a church may see how many of its
      // members are using it (in aggregate, above the suppression floor).
      shownInChurchAggregates: true,
    },
    select: { id: true },
  })

  for (const [moduleIndex, mod] of COURSE.modules.entries()) {
    const created = await prisma.courseModule.create({
      data: {
        courseId: course.id,
        position: moduleIndex + 1,
        title: mod.title,
        bodyMarkdown: mod.bodyMarkdown,
      },
      select: { id: true },
    })

    for (const [questionIndex, q] of mod.questions.entries()) {
      await prisma.courseQuestion.create({
        data: {
          moduleId: created.id,
          position: questionIndex + 1,
          kind: q.kind,
          prompt: q.prompt,
          options: q.options ?? undefined,
          correctOptionIndex: q.correctOptionIndex ?? null,
          // Reflection questions carry no points and cannot fail anyone.
          points: q.kind === 'OBJECTIVE' ? (q.points ?? 1) : 0,
        },
      })
    }
  }

  console.log(`seeded ${COURSE.slug} with ${COURSE.modules.length} modules`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
