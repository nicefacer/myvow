/**
 * The dispute deadline run (plan task B2; decision D10, amendment M4).
 *
 * Silence from either side escalates a claim to a named human and awards the
 * money to nobody. That is the whole job: this route moves no money and can
 * move none -- the claim state table gives SYSTEM one edge, to
 * AWAITING_REVIEW, and resolving a claim is not it.
 *
 * It matters that this runs often enough. A claim sitting past its deadline is
 * a buyer waiting with their money frozen and a seller waiting to be paid, so
 * hourly is the right cadence -- the same as the escrow release cron, and for
 * the same reason.
 *
 * Returns counts only, never a figure or a user id. Idempotent: a claim that
 * has already escalated matches nothing.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { escalateOverdueClaims } from '@/lib/disputes/settle'
import { constantTimeEqual, handle, HttpError } from '@/lib/course-builder/http'

export const maxDuration = 60

export async function POST(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || !constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
      throw new HttpError(401, 'Unauthorized')
    }
    return NextResponse.json(await escalateOverdueClaims())
  })
}
