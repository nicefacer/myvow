import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'
import { getIdentity } from '@/lib/identity'
import { sendReferralJoinedEmail } from '@/lib/email'

/**
 * Slice 14 Task 1: when a signup carries a referral code, the inviter and
 * the new member become mutual friends automatically, and the inviter is
 * told (in-app + email). This composes the existing Follow / Notification /
 * ReferralLink machinery -- no schema change.
 *
 * Resolution reuses the same ReferralLink lookup as
 * src/lib/referrals.ts#recordReferralConversion (code -> link -> owning
 * user), rather than reaching into ReferralAttribution: this function is
 * meant to be callable on its own with a raw code, the same way
 * recordReferralConversion is, and not depend on that call having already
 * run first.
 */
export async function linkReferredFriend(
  newUserId: string,
  referralCode: string | null | undefined
): Promise<void> {
  try {
    if (!referralCode) return

    const link = await prisma.referralLink.findUnique({
      where: { code: referralCode },
      select: { userId: true },
    })
    if (!link) return // unknown code -- nothing to link

    const inviterId = link.userId
    if (inviterId === newUserId) return // self-referral -- no self-follow

    // displayName is public (not PHI) and stays a direct User read; the
    // inviter's email is PHI and must come from the sealed identity record
    // via getIdentity, never a direct User.email select (see identity.ts).
    const [inviterUser, joinerUser, inviterIdentity] = await Promise.all([
      prisma.user.findUnique({ where: { id: inviterId }, select: { displayName: true } }),
      prisma.user.findUnique({ where: { id: newUserId }, select: { displayName: true } }),
      getIdentity(inviterId),
    ])
    if (!inviterUser) return

    const joinerName = joinerUser?.displayName ?? 'Member'
    const inviterName = inviterUser.displayName ?? 'Member'

    // Mutual friendship -- both directions, idempotent via the
    // @@unique([followerId, followingId]) + skipDuplicates so a re-run
    // (e.g. a retried request) never errors or double-creates. The
    // Notification and email below are NOT deduped the same way -- a repeat
    // call for the same inviter/joiner pair would re-notify and re-email.
    // That can't happen from the register route today (a repeat signup with
    // the same identity 409s before this ever runs), so it's left as-is
    // rather than added complexity against a case that can't occur yet.
    await prisma.follow.createMany({
      data: [
        { followerId: inviterId, followingId: newUserId },
        { followerId: newUserId, followingId: inviterId },
      ],
      skipDuplicates: true,
    })

    // Category `friends`, whose email default is off -- the dedicated
    // referral email below is the email for this event, and routing through
    // notify() as well would send two. What notify() adds here is the push
    // channel and the person's own preference overriding the default.
    await notify({
      userId: inviterId,
      category: 'friends',
      title: 'You have a new friend',
      message: `${joinerName} joined MyVow through your invite -- you're now connected as friends.`,
      link: '/client/dashboard/friends',
    })

    if (inviterIdentity?.email) {
      await sendReferralJoinedEmail({ to: inviterIdentity.email, inviterName, joinerName })
    }
  } catch (err) {
    // Best-effort: registration must never fail because of this.
    console.error('[referral-onboarding] linkReferredFriend failed', err)
  }
}

/** Public "who invited me" lookup -- id + display name only, never PHI. */
export async function invitedBy(userId: string): Promise<{ id: string; name: string } | null> {
  try {
    const attribution = await prisma.referralAttribution.findUnique({
      where: { referredUserId: userId },
      select: { referrer: { select: { id: true, displayName: true } } },
    })
    if (!attribution) return null
    return { id: attribution.referrer.id, name: attribution.referrer.displayName ?? 'Member' }
  } catch (err) {
    console.error('[referral-onboarding] invitedBy failed', err)
    return null
  }
}
