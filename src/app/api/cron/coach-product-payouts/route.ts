import { NextResponse } from 'next/server'
import { liveStripe, runProductOrderSweep } from '@/lib/coach-products/orders'
import { liveStripe as liveCourseStripe, settleDueCourseSales } from '@/lib/course-builder/sales'
import { handle, HttpError, isCronAuthorized } from '@/lib/course-builder/http'

export const maxDuration = 300

/**
 * Accepts coach-product deliveries the buyer never answered
 * (COACH_PRODUCT_ACCEPTANCE_DAYS), then credits each coach's wallet with their
 * share of accepted orders whose refund hold (COACH_PRODUCT_PAYOUT_HOLD_DAYS)
 * has passed. It then releases paid course sales into the wallet the same way
 * (settleDueCourseSales): there is no separate course cron. Idempotent per
 * order and per sale; returns counts only. Scheduled by
 * deploy/systemd/myvow-cron-coach-product-payouts.timer.
 *
 * THE TWO SWEEPS ARE ISOLATED FROM EACH OTHER. Since the course payout cron was
 * retired (resolution R1) this route is the only thing that credits a course
 * sale, and course earnings have already been silently lost once in this
 * repository's history. Awaited in sequence with nothing between them, one
 * coach-product order that reliably throws -- a failed defer() update, a
 * missing counselor row, a transaction timeout -- would propagate out and the
 * course half would never run, hourly and indefinitely, visible only as a 500
 * in the journal. So each sweep is caught on its own, each reports its own
 * result, and a failure is logged with its cause. The run answers 500 only when
 * BOTH failed, so a wholly dead run is still an alert and a half-dead one is
 * still reported as `{ failed: true }` against the half that failed.
 */
export async function POST(req: Request) {
  return handle(async () => {
    if (!isCronAuthorized(req)) throw new HttpError(401, 'Unauthorized')

    // Resolved inside each attempt: building the live client is itself a thing
    // that can fail, and a Stripe key problem on one surface must not stop the
    // other either.
    const products = await attempt('coach-product orders', async () => runProductOrderSweep(await liveStripe()))
    const courses = await attempt('course sales', async () => settleDueCourseSales(await liveCourseStripe()))

    if (products === FAILED && courses === FAILED) {
      throw new HttpError(500, 'Both earning sweeps failed; see the journal for the causes.')
    }
    return NextResponse.json({ products, courses })
  })
}

/** What a sweep reports when it threw. Never an empty success, which would read as "nothing to do". */
const FAILED = { failed: true } as const

async function attempt<T>(what: string, run: () => Promise<T>): Promise<T | typeof FAILED> {
  try {
    return await run()
  } catch (err) {
    console.error(`[cron] the ${what} sweep failed; the other sweep in this run is unaffected`, err)
    return FAILED
  }
}
