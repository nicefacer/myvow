/**
 * Withdrawals from the seller balance (Slice 23c).
 *
 * Owner decision: selling needs no payout account, withdrawing does, and a
 * seller withdraws whenever they choose. The destination is a Stripe Connect
 * Express account -- Stripe holds the seller's identity and bank details, MyVow
 * never sees them. A coach who already onboarded as a counselor withdraws to
 * that account, so nobody onboards twice.
 *
 * A withdrawal, in order:
 *   1. under a per-seller advisory lock, read the AVAILABLE balance and refuse
 *      anything above it -- so two clicks cannot both spend the same money;
 *   2. in the same transaction, write the ShopPayout (REQUESTED) and a
 *      WITHDRAWAL ledger debit;
 *   3. create the Stripe transfer, keyed by the payout id so a retry can never
 *      pay twice; on success the payout is PAID;
 *   4. if Stripe refuses, the payout is FAILED and a WITHDRAWAL_RETURN entry
 *      puts the money back -- the ledger is append-only, so nothing is edited.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { sellerBalance } from './ledger'
import { walletLockKey } from '@/lib/wallet/lock'

export interface PayoutStripe {
  createExpressAccount(email: string): Promise<{ id: string }>
  createOnboardingLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<{ url: string }>
  retrieveAccountFlags(accountId: string): Promise<{ chargesEnabled: boolean; payoutsEnabled: boolean }>
  createTransfer(params: Stripe.TransferCreateParams, idempotencyKey: string): Promise<{ id: string }>
}

export async function livePayoutStripe(): Promise<PayoutStripe> {
  const { stripe } = await import('@/lib/stripe')
  return {
    async createExpressAccount(email) {
      const account = await stripe.accounts.create({ type: 'express', email, capabilities: { transfers: { requested: true } } })
      return { id: account.id }
    },
    async createOnboardingLink(account, returnUrl, refreshUrl) {
      const link = await stripe.accountLinks.create({ account, return_url: returnUrl, refresh_url: refreshUrl, type: 'account_onboarding' })
      return { url: link.url }
    },
    async retrieveAccountFlags(accountId) {
      const a = await stripe.accounts.retrieve(accountId)
      return { chargesEnabled: a.charges_enabled === true, payoutsEnabled: a.payouts_enabled === true }
    },
    createTransfer: (params, key) => stripe.transfers.create(params, { idempotencyKey: key }),
  }
}

/**
 * The smallest withdrawal: the owner's $100 threshold (D3), which also keeps a
 * transfer from ever being mostly fees. SHOP_MIN_WITHDRAWAL_CENTS overrides it
 * with any whole number of cents >= 1; anything else falls back to 10000.
 */
export function minWithdrawalCents(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.SHOP_MIN_WITHDRAWAL_CENTS ?? '', 10)
  return Number.isInteger(v) && v >= 1 ? v : 10_000
}

export type PayoutDestination =
  | { ready: true; accountId: string; via: 'counselor' | 'shop' }
  | { ready: false; via: 'counselor' | 'shop' | 'none' }

/** Where this seller's money would go, if anywhere yet. */
export async function payoutDestination(userId: string): Promise<PayoutDestination> {
  const counselor = await prisma.counselor.findUnique({
    where: { userId },
    select: { stripeConnectAccountId: true, payoutsEnabled: true },
  })
  if (counselor?.stripeConnectAccountId) {
    return counselor.payoutsEnabled
      ? { ready: true, accountId: counselor.stripeConnectAccountId, via: 'counselor' }
      : { ready: false, via: 'counselor' }
  }
  const shop = await prisma.shopPayoutAccount.findUnique({
    where: { userId },
    select: { stripeConnectAccountId: true, payoutsEnabled: true },
  })
  if (!shop) return { ready: false, via: 'none' }
  return shop.payoutsEnabled ? { ready: true, accountId: shop.stripeConnectAccountId, via: 'shop' } : { ready: false, via: 'shop' }
}

/**
 * Starts or resumes onboarding. Reuses a counselor's existing Connect account
 * when there is one; otherwise creates (once) the seller's own.
 */
export async function startPayoutOnboarding(
  input: { userId: string; email: string; returnUrl: string; refreshUrl: string },
  stripeApi: PayoutStripe
): Promise<{ url: string }> {
  const counselor = await prisma.counselor.findUnique({
    where: { userId: input.userId },
    select: { id: true, stripeConnectAccountId: true },
  })
  let accountId = counselor?.stripeConnectAccountId ?? null
  if (!accountId) {
    const existing = await prisma.shopPayoutAccount.findUnique({ where: { userId: input.userId }, select: { stripeConnectAccountId: true } })
    accountId = existing?.stripeConnectAccountId ?? null
  }
  if (!accountId) {
    const created = await stripeApi.createExpressAccount(input.email)
    accountId = created.id
    if (counselor) {
      await prisma.counselor.update({ where: { id: counselor.id }, data: { stripeConnectAccountId: accountId } })
    } else {
      await prisma.shopPayoutAccount.create({ data: { userId: input.userId, stripeConnectAccountId: accountId } })
    }
  }
  return stripeApi.createOnboardingLink(accountId, input.returnUrl, input.refreshUrl)
}

export async function withdraw(
  userId: string,
  requestedCents: number | null,
  stripeApi: PayoutStripe,
  now: Date = new Date()
): Promise<{ payoutId: string; amountCents: number; status: 'PAID' | 'FAILED' }> {
  const destination = await payoutDestination(userId)
  if (!destination.ready) throw new HttpError(409, 'Set up your payout account before withdrawing.')

  const claim = await prisma.$transaction(async (tx) => {
    // One withdrawal at a time per seller: the balance read and the debit are
    // atomic against a double-click.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${walletLockKey(userId)}))`
    const entries = await tx.shopSellerLedgerEntry.findMany({
      where: { sellerUserId: userId, walletKind: 'FIAT', availableAt: { lte: now } },
      select: { amountCents: true },
    })
    const available = entries.reduce((sum, e) => sum + e.amountCents, 0)
    const amount = requestedCents ?? available
    if (!Number.isInteger(amount) || amount <= 0) throw new HttpError(409, 'There is nothing available to withdraw yet.')
    if (amount > available) throw new HttpError(409, 'That is more than your available balance.')
    if (amount < minWithdrawalCents()) throw new HttpError(409, `The smallest withdrawal is $${(minWithdrawalCents() / 100).toFixed(2)}.`)

    const payout = await tx.shopPayout.create({
      data: { sellerUserId: userId, amountCents: amount, destinationAccountId: destination.accountId },
      select: { id: true },
    })
    await tx.shopSellerLedgerEntry.create({
      data: { sellerUserId: userId, kind: 'WITHDRAWAL', amountCents: -amount, payoutId: payout.id, availableAt: now },
    })
    return { payoutId: payout.id, amount }
  })

  try {
    const transfer = await stripeApi.createTransfer(
      {
        amount: claim.amount,
        currency: 'usd',
        destination: destination.accountId,
        metadata: { type: 'shop_withdrawal', payoutId: claim.payoutId },
      },
      // Stripe deduplicates on this key, so a retry cannot pay twice.
      `shop-withdrawal-${claim.payoutId}`
    )
    await prisma.shopPayout.update({
      where: { id: claim.payoutId },
      data: { status: 'PAID', stripeTransferId: transfer.id, paidAt: new Date() },
    })
    return { payoutId: claim.payoutId, amountCents: claim.amount, status: 'PAID' }
  } catch (err) {
    // Money back to the balance, as a new entry: the ledger is append-only.
    await prisma.$transaction([
      prisma.shopPayout.update({
        where: { id: claim.payoutId },
        data: { status: 'FAILED', failureReason: (err instanceof Error ? err.message : 'transfer failed').slice(0, 300) },
      }),
      prisma.shopSellerLedgerEntry.create({
        data: { sellerUserId: userId, kind: 'WITHDRAWAL_RETURN', amountCents: claim.amount, payoutId: claim.payoutId, availableAt: new Date() },
      }),
    ])
    console.error('[shop-payouts] transfer failed', { payoutId: claim.payoutId })
    return { payoutId: claim.payoutId, amountCents: claim.amount, status: 'FAILED' }
  }
}

/** A seller's own withdrawals, newest first. */
export async function listPayouts(userId: string) {
  return prisma.shopPayout.findMany({
    where: { sellerUserId: userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: { id: true, amountCents: true, status: true, createdAt: true, paidAt: true },
  })
}

export { sellerBalance }
