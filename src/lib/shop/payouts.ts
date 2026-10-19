/**
 * Withdrawals from the seller balance (Slice 23c).
 *
 * Owner decision: selling needs no payout account, withdrawing does, and a
 * seller asks to withdraw during the weekly window. The destination is a Stripe Connect
 * Express account -- Stripe holds the seller's identity and bank details, MyVow
 * never sees them. A coach who already onboarded as a counselor withdraws to
 * that account, so nobody onboards twice.
 *
 * A withdrawal is a request (money-safety core): src/lib/money/requests.ts
 * claims the balance and queues a REQUESTED ShopPayout, inside the weekly
 * window. This file holds the destination and onboarding. The Stripe transfer
 * (keyed by the payout id so a retry can never pay twice) and the return of a
 * failed one as a WITHDRAWAL_RETURN entry belong to the Friday run, never to
 * the request.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { sellerBalance } from './ledger'

export interface PayoutStripe {
  createExpressAccount(email: string): Promise<{ id: string }>
  createOnboardingLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<{ url: string }>
  retrieveAccountFlags(accountId: string): Promise<{ chargesEnabled: boolean; payoutsEnabled: boolean }>
  /** The platform's own USD balance available to transfer (cents), not the seller's. */
  retrieveBalance(): Promise<{ availableCents: number }>
  createTransfer(params: Stripe.TransferCreateParams, idempotencyKey: string): Promise<{ id: string }>
  /**
   * The transfers Stripe has already made for this payout (matched on
   * metadata.payoutId), oldest first. Stripe forgets an idempotency key after 24
   * hours and the Friday run is weekly, so this is the only thing that stops a
   * transfer whose answer was lost from being sent a second time. Stripe cannot
   * filter transfers by metadata, so the implementation lists the destination
   * account's transfers since `createdAfter` (the payout cannot have been paid
   * before it was requested) and matches in code.
   */
  listTransfersFor(query: { payoutId: string; destinationAccountId: string; createdAfter: Date }): Promise<Array<{ id: string }>>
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
    async retrieveBalance() {
      const balance = await stripe.balance.retrieve()
      const availableCents = balance.available.filter((b) => b.currency === 'usd').reduce((sum, b) => sum + b.amount, 0)
      return { availableCents }
    },
    createTransfer: (params, key) => stripe.transfers.create(params, { idempotencyKey: key }),
    async listTransfersFor({ payoutId, destinationAccountId, createdAfter }) {
      // Whole seconds, rounded down, so a transfer made a moment after the
      // request can never fall outside the window.
      const gte = Math.floor(createdAfter.getTime() / 1000)
      const found: Array<{ id: string; created: number }> = []
      for await (const transfer of stripe.transfers.list({ destination: destinationAccountId, created: { gte }, limit: 100 })) {
        if (transfer.metadata?.payoutId === payoutId) found.push({ id: transfer.id, created: transfer.created })
      }
      return found.sort((a, b) => a.created - b.created).map(({ id }) => ({ id }))
    },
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
