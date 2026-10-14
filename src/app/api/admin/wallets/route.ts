/**
 * GET/POST /api/admin/wallets -- an admin looks up a user's fiat wallet and
 * debits money the user owes MyVow, or credits a correction (owner decision
 * 2026-10-14). The user is found by email; a debit may take the wallet
 * negative, and the user's next earnings repay it before anything is
 * withdrawable. Every adjustment carries a reason and the admin's id, and the
 * user is notified (src/lib/wallet/wallet.ts).
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, HttpError, parseBody } from '@/lib/coach-storefront/http'
import { requireShopAdmin } from '@/app/api/admin/shop/admin'
import { findUserIdByEmail, getIdentity } from '@/lib/identity'
import { adjustWallet, MAX_ADJUSTMENT_CENTS, walletBalance, walletHistory } from '@/lib/wallet/wallet'

export const dynamic = 'force-dynamic'

async function userByEmail(raw: unknown): Promise<string> {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (!email || !email.includes('@')) throw new HttpError(400, "Enter the user's email.")
  const userId = await findUserIdByEmail(email)
  if (!userId) throw new HttpError(404, 'No user has that email.')
  return userId
}

async function snapshot(userId: string) {
  const [identity, balance, history] = await Promise.all([getIdentity(userId), walletBalance(userId), walletHistory(userId, 50)])
  return {
    user: { id: userId, name: identity ? `${identity.firstName} ${identity.lastName}`.trim() : 'Unknown user', email: identity?.email ?? null },
    balance,
    history,
  }
}

export async function GET(req: Request) {
  return handle(async () => {
    await requireShopAdmin()
    const userId = await userByEmail(new URL(req.url).searchParams.get('email'))
    return NextResponse.json(await snapshot(userId))
  })
}

const bodySchema = z.object({
  email: z.string().trim().max(320),
  direction: z.enum(['DEBIT', 'CREDIT']),
  amountCents: z.number().int().min(1).max(MAX_ADJUSTMENT_CENTS),
  note: z.string().trim().min(5).max(300),
})

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireShopAdmin()
    const data = await parseBody(req, bodySchema)
    const userId = await userByEmail(data.email)
    const { entryId } = await adjustWallet({
      adminUserId: actor.userId,
      userId,
      direction: data.direction,
      amountCents: data.amountCents,
      note: data.note,
    })
    return NextResponse.json({ entryId, ...(await snapshot(userId)) }, { status: 201 })
  })
}
