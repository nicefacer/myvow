import { prisma } from '@/lib/prisma'
import { retireReviewsForDeletedAccount } from '@/lib/reviews/transitions'

/**
 * Account deletion — one implementation, used by every "delete my account"
 * surface in the app.
 *
 * Strategy: purge everything personal, then anonymise the `User` row rather
 * than dropping it. Several older tables (Order, BlogPost, Comment, Staff,
 * PayrollRecord …) hold ministry business records and do not cascade, so a
 * hard delete would either fail on a foreign key or destroy records the
 * organisation is required to keep. Anonymising erases the PII while leaving
 * those records referentially intact.
 */
export async function deleteAccount(userId: string) {
  await prisma.$transaction(async (tx) => {
    // Case profile first — plans and reviews hang off it.
    const profile = await tx.covenantCaseProfile.findUnique({
      where: { userId },
      select: { id: true },
    })
    if (profile) {
      await tx.restorationPlan.deleteMany({ where: { caseProfileId: profile.id } })

      // Reviews are no longer simply deleted. A review with any history --
      // a claim, a withdrawal, a release, a reveal -- is referenced by an
      // append-only log that cannot be erased, so deleting it would fail and
      // take this whole erasure request with it. retireReviewsForDeletedAccount
      // deletes the reviews it can and closes and de-identifies the rest.
      const { retained } = await retireReviewsForDeletedAccount(tx, profile.id)

      if (retained === 0) {
        await tx.covenantCaseProfile.delete({ where: { id: profile.id } })
      } else {
        // The kept reviews hold a Restrict key on the profile, so it stays --
        // emptied of everything clinical and marked as belonging to a deleted
        // account, which also keeps it out of the ACTIVE and RESTORED counts.
        // What is left is a row id, the pseudonym mirror and timestamps.
        await tx.covenantCaseProfile.update({
          where: { id: profile.id },
          data: {
            status: 'DELETED',
            assessmentData: {},
            activePathway: null,
            pathwayStartDate: null,
            denominationalPreference: null,
            riskLevel: null,
            knownFacts: null,
            crisisClassification: null,
            escalationStatus: null,
            escalationReason: null,
            escalationSource: null,
          },
        })
      }
    }

    // Assistant threads. These were previously missed: the `User` row is
    // anonymised rather than deleted, so the cascade on aiConversations never
    // fired and a full transcript of someone's marriage crisis survived their
    // own deletion request. Messages cascade from the thread.
    await tx.aiConversation.deleteMany({ where: { userId } })
    // Agreements made in those threads. They key to the thread by id only, on
    // purpose, so nothing cascades to them -- and the User row is anonymised
    // rather than deleted, so its cascade never fires either.
    await tx.conversationAgreement.deleteMany({ where: { userId } })

    // The sealed identity record. Dropping it is what completes erasure for
    // counseling history: counseling_sessions and counseling_messages key off
    // the pseudonymous subjectId and hold no name, so once users_phi is gone
    // and the User row is anonymised, that history is de-identified rather
    // than destroyed. This is the point of the split — the ministry can meet
    // its record-retention obligations and the person's erasure request at the
    // same time, instead of having to choose.
    await tx.userPhi.deleteMany({ where: { userId } })

    // Personal MyVow data.
    await tx.chatFeedback.deleteMany({ where: { userId } })
    await tx.xPEvent.deleteMany({ where: { userId } })
    await tx.userBadge.deleteMany({ where: { userId } })
    await tx.streak.deleteMany({ where: { userId } })
    await tx.journalEntry.deleteMany({ where: { userId } })
    await tx.marriageEvent.deleteMany({ where: { userId } })
    await tx.covenantCommunityComment.deleteMany({ where: { userId } })
    await tx.covenantCommunityPost.deleteMany({ where: { userId } })
    await tx.covenantSubscription.deleteMany({ where: { userId } })
    await tx.covenantPayment.deleteMany({ where: { userId } })

    // Credentials and sessions — nothing should survive that could sign in.
    await tx.trustedDevice.deleteMany({ where: { userId } })
    await tx.authCode.deleteMany({ where: { userId } })
    await tx.session.deleteMany({ where: { userId } })
    await tx.account.deleteMany({ where: { userId } })

    // Admin pages handed to this person. The `User` row is anonymised rather
    // than deleted, so the cascade on admin_page_grants never fired, and a
    // deleted account kept the standing access it had been given. Access has to
    // be withdrawn explicitly. The admin_page_grant_events rows stay: they are
    // append-only (the trigger would refuse the delete), and they name the
    // person only by id, which the anonymisation below de-identifies.
    await tx.adminPageGrant.deleteMany({ where: { userId } })

    // Anonymise the surviving user row.
    await tx.user.update({
      where: { id: userId },
      data: {
        email: `deleted+${userId}@deleted.invalid`,
        firstName: 'Deleted',
        lastName: 'User',
        phone: null,
        address: null,
        avatar: null,
        password: null,
        isActive: false,
        status: 'DELETED',
        deletedAt: new Date(),
        resetToken: null,
        resetTokenExp: null,
        tempPassword: null,
        loginVerifiedAt: null,
        stepUpVerifiedAt: null,
      },
    })
  })

  return { mode: 'anonymized' as const }
}
