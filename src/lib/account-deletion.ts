import { prisma } from '@/lib/prisma'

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
      await tx.humanReview.deleteMany({ where: { caseProfileId: profile.id } })
      await tx.covenantCaseProfile.delete({ where: { id: profile.id } })
    }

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
    await tx.passkeyCredential.deleteMany({ where: { userId } })
    await tx.session.deleteMany({ where: { userId } })
    await tx.account.deleteMany({ where: { userId } })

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
        webauthnChallenge: null,
        passkeyVerifiedAt: null,
      },
    })
  })

  return { mode: 'anonymized' as const }
}
