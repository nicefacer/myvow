import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { getIdentity } from '@/lib/identity'
import { decryptFromBytes } from '@/lib/encryption'

/**
 * GDPR-style data export: what ChatRestore holds about a member, in one JSON
 * download they can pull for themselves.
 *
 * Two of these reads used to be bare `findMany`/`findUnique` with no `select`,
 * and their rows were spread whole into the payload. That is the hazard
 * src/lib/reviews/queue.ts names -- "never a bare spread of a Prisma row into
 * the result... a spread is how identity comes back silently" -- pointing the
 * other way. The review queue was built so a reviewer reaches a member only
 * through a logged reveal; the reverse direction had no gate at all, so the
 * moment the human-review slice added columns, a member's own download started
 * handing back the clinical brief written about her and the staff account id
 * holding her case, and nothing in this file named either one.
 *
 * So both reads are explicit, and every field is mapped by hand below rather
 * than spread. Adding a column to either table is then a decision somebody
 * makes here, not a consequence of a migration.
 *
 * What is deliberately NOT in the export, and why:
 *
 *  - `reviewerId`. It is a staff account, not the member's data. A right of
 *    access is a right to one's own personal data and does not extend to
 *    identifying the clinician handling the case; in a church hub of a dozen
 *    people that id names the pastor. Staff are identifiable to a member
 *    through the pastoral relationship itself, not through a JSON file;
 *  - `briefText`. This one is arguable and the argument was had. It is
 *    unambiguously a record about the member, and Article 15 reaches it. It is
 *    also a clinician-to-clinician handover -- "Urgency / Risk Tier: URGENT",
 *    "Crisis Classification: HIGH_VOLATILITY", a line recommending
 *    "stabilization... and boundary containment" -- written to be read by
 *    somebody trained, about a marriage that is coming apart, and handed over
 *    with no one present. Disclosing it is right; disclosing it through an
 *    unattended download is not the way. So the export says plainly that a
 *    brief exists, when it was drafted and by what, and how to ask for it: the
 *    member learns of the record, which is what the right actually protects,
 *    and receives it with a person there. Silence about it would be the one
 *    answer that is wrong on both counts.
 *
 * Everything the member wrote, and every conclusion recorded against her -- her
 * own note, the reviewer's written answer, the risk grade, the crisis
 * classification, the assessment facts -- is in the export. The line is drawn
 * at other people's identities and at one clinical document, not around the
 * uncomfortable parts.
 */

/**
 * How a member asks for the full text of a brief written about them.
 *
 * A string and not a link, because it is copied into a JSON file a person may
 * read months from now: an address that has moved is worse than a sentence that
 * tells them who to ask.
 */
const BRIEF_DISCLOSURE_ROUTE =
  'Ask MyVow support for the clinical brief on this review. It is released with a member of the care team, who will go through it with you.'

export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    const userId = (session.user as any).id as string

    // covenant_case_profiles, covenant_subscriptions, journal_entries and
    // streaks are Phase-1 RLS tables (Slice 7). This is the member
    // downloading their own data, so those four run together through the
    // restricted app role; everything else here is not RLS-enabled yet and
    // stays on the plain client.
    const [
      user,
      identity,
      [caseProfile, subscription, journalEntries, streak, weeklyCheckIns],
      plans,
      marriageEvents,
      communityPosts,
      communityComments,
      payments,
      feedback,
      xpEvents,
      badges,
      humanReviews,
      agreements,
    ] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true, avatar: true, role: true, createdAt: true, updatedAt: true,
          // No PII off User: name, email, phone AND the contact address all come
          // from the sealed identity record via getIdentity below.
        },
      }),
      getIdentity(userId),
      withRls(userId, 'MEMBER', (tx) =>
        Promise.all([
          tx.covenantCaseProfile.findUnique({
            where: { userId },
            // Every scalar on the profile except `userId`, which the export already
            // carries as `user.id`. Listed rather than defaulted so the next column
            // added to this table -- this slice made `riskLevel` a graded value on
            // every case rather than an occasional one -- arrives here as a
            // decision instead of as a surprise.
            select: {
              id: true,
              subjectId: true,
              consentAcknowledgedAt: true,
              originContextClass: true,
              status: true,
              assessmentData: true,
              activePathway: true,
              pathwayDay: true,
              pathwayStartDate: true,
              denominationalPreference: true,
              riskLevel: true,
              knownFacts: true,
              crisisClassification: true,
              escalationStatus: true,
              escalationReason: true,
              createdAt: true,
              updatedAt: true,
            },
          }),
          tx.covenantSubscription.findUnique({ where: { userId } }),
          tx.journalEntry.findMany({ where: { userId } }),
          tx.streak.findUnique({ where: { userId } }),
          tx.weeklyCheckIn.findMany({ where: { userId }, orderBy: { weekStart: 'desc' } }),
        ])
      ),
      prisma.restorationPlan.findMany({
        where: { caseProfile: { userId } },
        include: { days: true },
      }),
      prisma.marriageEvent.findMany({ where: { userId } }),
      prisma.covenantCommunityPost.findMany({ where: { userId } }),
      prisma.covenantCommunityComment.findMany({ where: { userId } }),
      prisma.covenantPayment.findMany({ where: { userId } }),
      prisma.chatFeedback.findMany({ where: { userId } }),
      prisma.xPEvent.findMany({ where: { userId } }),
      prisma.userBadge.findMany({ where: { userId }, include: { badge: true } }),
      prisma.humanReview.findMany({
        where: { caseProfile: { userId } },
        // `reviewerId` and `briefText` are absent on purpose -- see the note at
        // the top of this file. The brief's metadata is selected because the
        // export reports that a brief exists; the text itself is never read
        // here, so it cannot reach the payload even by accident.
        select: {
          id: true,
          status: true,
          priority: true,
          submittedSummary: true,
          reviewerFeedback: true,
          dueAt: true,
          claimedAt: true,
          completedAt: true,
          cancelledAt: true,
          createdAt: true,
          updatedAt: true,
          briefGeneratedAt: true,
          briefModel: true,
        },
      }),
      // RLS-enforced, so read as the member. The reference code is not
      // selected: it is staff's handle on the record, and the owner's rule is
      // that the member is never shown it. What they agreed to is theirs.
      withRls(userId, 'MEMBER', (tx) =>
        tx.conversationAgreement.findMany({
          where: { userId },
          orderBy: { createdAt: 'asc' },
          select: { kind: true, encryptedSummary: true, conversationId: true, createdAt: true },
        })
      ),
    ])

    const payload = {
      exportedAt: new Date().toISOString(),
      format: 'myvow-user-export-v1',
      // Name, email and phone come from the sealed identity record; the rest of
      // the account fields come off User. Merged here so the export shape is
      // unchanged for the member downloading their data.
      user: user
        ? {
            ...user,
            email: identity?.email ?? null,
            firstName: identity?.firstName ?? null,
            lastName: identity?.lastName ?? null,
            phone: identity?.phone ?? null,
            address: identity?.address ?? null,
          }
        : null,
      caseProfile,
      subscription,
      restorationPlans: plans,
      journalEntries,
      // Weekly Check-Ins with the sealed note opened: it is hers.
      weeklyCheckIns: weeklyCheckIns.map((c) => ({
        weekStart: c.weekStart,
        emotionalStability: c.emotionalStability,
        boundaryConsistency: c.boundaryConsistency,
        communication: c.communication,
        spiritualPractice: c.spiritualPractice,
        hope: c.hope,
        note: c.encryptedNote && c.encryptedNote.length > 0 ? decryptFromBytes(Buffer.from(c.encryptedNote)) : null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
      marriageEvents,
      communityPosts,
      communityComments,
      payments,
      chatFeedback: feedback,
      conversationAgreements: agreements.map((a) => ({
        kind: a.kind,
        summary: decryptFromBytes(Buffer.from(a.encryptedSummary)),
        conversationId: a.conversationId,
        createdAt: a.createdAt,
      })),
      gamification: { streak, xpEvents, badges },
      // Mapped field by field rather than spread, so the shape of this part of
      // the download is stated in one place and a column added to
      // `human_reviews` cannot join it silently.
      humanReviews: humanReviews.map((review) => ({
        id: review.id,
        status: review.status,
        priority: review.priority,
        /** What the member wrote when she asked for a person. Hers. */
        yourRequest: review.submittedSummary,
        /** What the reviewer wrote back. Addressed to her, so it is hers too. */
        reviewerAnswer: review.reviewerFeedback,
        dueAt: review.dueAt,
        claimedAt: review.claimedAt,
        completedAt: review.completedAt,
        cancelledAt: review.cancelledAt,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
        // Told about, not handed over. A member learns that a clinical brief
        // was written about her, when, and how to get it -- which is what the
        // right of access protects -- without a handover written for a
        // clinician arriving in a download with nobody there.
        clinicalBrief: review.briefGeneratedAt
          ? {
              exists: true,
              draftedAt: review.briefGeneratedAt,
              draftedBy: review.briefModel,
              howToObtain: BRIEF_DISCLOSURE_ROUTE,
            }
          : { exists: false },
      })),
    }

    const filename = `myvow-export-${userId}-${Date.now()}.json`
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        'content-type': 'application/json',
        'content-disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (err) {
    console.error('[account/export GET]', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}
