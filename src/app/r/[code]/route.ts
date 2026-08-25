import { NextRequest, NextResponse } from 'next/server'
import { recordReferralClick } from '@/lib/referrals'

/**
 * Referral entry point: /r/<code>
 *
 * Records the click, then forwards to the link's destination with the code
 * attached so registration can attribute the conversion.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code } = await params

  const link = await recordReferralClick(code)
  const destination = link?.destination ?? '/register'

  const target = new URL(destination, request.url)
  if (link) target.searchParams.set('ref', link.code)

  return NextResponse.redirect(target)
}
