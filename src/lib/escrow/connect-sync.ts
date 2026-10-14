import { prisma } from '@/lib/prisma'

/**
 * Connect account capability state, as MyVow cares about it.
 *
 * Stripe reports several flags; only these two decide whether money can reach
 * a counselor. Narrowing here means the mapping is stated once and the rest of
 * the codebase never reads a raw Stripe account object.
 */
export interface ConnectAccountFlags {
  chargesEnabled: boolean
  payoutsEnabled: boolean
}

/**
 * Both flags, not either.
 *
 * charges_enabled without payouts_enabled describes an account that can take
 * money but not receive it -- which is precisely the state that strands funds
 * in escrow with no way to settle them.
 */
export function derivePayoutsEnabled(flags: ConnectAccountFlags): boolean {
  return flags.chargesEnabled && flags.payoutsEnabled
}

/**
 * The only writer of Counselor.payoutsEnabled (and, since Slice 23c, of
 * ShopPayoutAccount.payoutsEnabled for shop sellers).
 *
 * Two callers reach it -- the account.updated webhook and the onboarding
 * return -- so the mapping from Stripe's flags to MyVow's column exists in one
 * place. Before this existed the column was read in four places and written in
 * none, which meant every counselor was permanently false and no booking could
 * be taken.
 *
 * An unknown account is not an error. The same Stripe account can serve other
 * integrations, and an account.updated we do not recognise is ordinary.
 */
export async function syncConnectAccountState(input: {
  stripeConnectAccountId: string
  flags: ConnectAccountFlags
  now?: Date
}): Promise<{ matched: boolean; payoutsEnabled: boolean }> {
  const ready = derivePayoutsEnabled(input.flags)

  const counselor = await prisma.counselor.findUnique({
    where: { stripeConnectAccountId: input.stripeConnectAccountId },
    select: { id: true, stripeOnboardedAt: true },
  })
  if (!counselor) {
    // Slice 23c: a shop seller's withdrawal account, kept current by the same
    // webhook and the same both-flags rule.
    const shopAccount = await prisma.shopPayoutAccount.findUnique({
      where: { stripeConnectAccountId: input.stripeConnectAccountId },
      select: { userId: true, onboardedAt: true },
    })
    if (!shopAccount) return { matched: false, payoutsEnabled: ready }
    await prisma.shopPayoutAccount.update({
      where: { userId: shopAccount.userId },
      data: {
        payoutsEnabled: ready,
        ...(ready && shopAccount.onboardedAt === null ? { onboardedAt: input.now ?? new Date() } : {}),
      },
    })
    return { matched: true, payoutsEnabled: ready }
  }

  await prisma.counselor.update({
    where: { id: counselor.id },
    data: {
      payoutsEnabled: ready,
      // Stamped once. This records when onboarding first completed, not when
      // the most recent webhook arrived -- Stripe fires account.updated for
      // many reasons long after onboarding.
      ...(ready && counselor.stripeOnboardedAt === null
        ? { stripeOnboardedAt: input.now ?? new Date() }
        : {}),
    },
  })

  return { matched: true, payoutsEnabled: ready }
}
