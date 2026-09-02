/**
 * Remediation: clean up case profiles created by the old auto-create behaviour.
 *
 *   npm run cases:remediate           # report only (default)
 *   npm run cases:remediate -- --apply
 *
 * Before the consent gate landed, /api/myvow-ai/chat and the profile GET opened
 * a CovenantCaseProfile for anyone who touched the assistant. That left two
 * different kinds of row behind, and they need opposite treatment:
 *
 *   Administrative accounts (staff/admin) — a marriage case file on an employee
 *     is an artifact with no legitimate purpose. Delete it.
 *
 *   Members — a case profile is a legitimate record for them. The defect is the
 *     missing consent, not the row. Deleting it would destroy real clinical
 *     history. These are reported so consent can be captured on next visit.
 *
 * Nothing is deleted if it carries clinical content or attachments — assessment
 * facts, a restoration plan, a human review, or an open escalation. A profile
 * like that is evidence of something that actually happened, whoever it belongs
 * to, and a human should look at it before it goes.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { isAdministrativeRole, isCounselingSubjectRole } from '../src/lib/roles'

const prisma = new PrismaClient()
const apply = process.argv.includes('--apply')

async function main() {
  const profiles = await prisma.covenantCaseProfile.findMany({
    include: {
      user: { select: { id: true, email: true, role: true } },
      _count: { select: { restorationPlans: true, humanReviews: true } },
    },
    orderBy: { createdAt: 'asc' },
  })

  const deletable: typeof profiles = []
  const held: string[] = []
  const needConsent: string[] = []

  for (const p of profiles) {
    const facts = JSON.stringify(p.assessmentData ?? {})
    const attachments =
      p._count.restorationPlans + p._count.humanReviews > 0 ||
      Boolean(p.escalationStatus) ||
      Boolean(p.riskLevel) ||
      Boolean(p.knownFacts) ||
      facts !== '{}'

    const label = `${p.user.role} ${p.user.email} (profile ${p.id})`

    if (isCounselingSubjectRole(p.user.role)) {
      if (!p.consentAcknowledgedAt) {
        needConsent.push(
          `  ${label}` +
            (attachments ? ' — has clinical content; keep and capture consent' : ' — empty; capture consent on next visit')
        )
      }
      continue
    }

    if (!isAdministrativeRole(p.user.role) && p.user.role !== 'COACH') {
      held.push(`  ${label} — unexpected role, left alone`)
      continue
    }

    if (attachments) {
      // Refuse to delete anything that records something real. An escalation or
      // a human review on a staff account still describes an actual event.
      held.push(
        `  ${label} — HELD: carries clinical content or attachments ` +
          `(plans=${p._count.restorationPlans} reviews=${p._count.humanReviews} ` +
          `escalation=${p.escalationStatus ?? 'none'} risk=${p.riskLevel ?? 'none'})`
      )
      continue
    }

    deletable.push(p)
  }

  console.log(`case profiles: ${profiles.length}\n`)

  console.log(`Artifacts on non-subject accounts, safe to delete: ${deletable.length}`)
  deletable.forEach((p) =>
    console.log(`  ${p.user.role} ${p.user.email} — empty, opened ${p.createdAt.toISOString().slice(0, 10)}`)
  )

  if (held.length) {
    console.log(`\nHeld for human review: ${held.length}`)
    held.forEach((h) => console.log(h))
  }

  if (needConsent.length) {
    console.log(`\nMember profiles without recorded consent: ${needConsent.length}`)
    console.log('NOT deleted — these are legitimate records with a missing consent stamp.')
    needConsent.forEach((n) => console.log(n))
  }

  if (!apply) {
    console.log('\n(report only — pass --apply to delete the artifacts listed above)')
    return
  }

  if (deletable.length === 0) {
    console.log('\nNothing to delete.')
    return
  }

  await prisma.covenantCaseProfile.deleteMany({
    where: { id: { in: deletable.map((p) => p.id) } },
  })
  console.log(`\nDeleted ${deletable.length} artifact profile(s).`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
