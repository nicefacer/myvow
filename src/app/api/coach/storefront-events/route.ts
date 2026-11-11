/**
 * POST /api/coach/storefront-events -- the click beacon (spec 6.1).
 *
 * Accepts exactly one kind, SECTION_CLICK: which button or link on a
 * storefront was used. Every other kind is derived on the server from what
 * actually happened (a render, a checkout, a webhook) and is never taken from
 * a browser, so a script cannot inflate a coach's views or sales.
 *
 * Open to signed-out visitors, since browsing a storefront needs no account.
 * Nothing about the visitor is stored: the IP is used only as an in-memory
 * rate-limit key and is never written. The target must match CLICK_TARGET, so
 * free text from a browser never reaches the coach's dashboard.
 *
 * Always 204, even when the write is skipped: a beacon has no one to tell.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { rateLimit } from '@/lib/rate-limit'
import { rateLimitIp } from '@/lib/security/client-ip'
import { CLICK_TARGET, recordForHandle } from '@/lib/coach-storefront/events'

export const dynamic = 'force-dynamic'

const HANDLE = /^[a-z0-9][a-z0-9-]{0,99}$/

export async function POST(req: Request) {
  const done = new Response(null, { status: 204 })
  const ip = rateLimitIp(req.headers)
  if (!rateLimit({ key: `storefront-click:${ip}`, limit: 60, windowMs: 60_000 }).success) return done

  const raw: unknown = await req.json().catch(() => null)
  if (typeof raw !== 'object' || raw === null) return done
  const { handle, target } = raw as Record<string, unknown>
  if (typeof handle !== 'string' || !HANDLE.test(handle)) return done
  if (typeof target !== 'string' || !CLICK_TARGET.test(target)) return done

  await recordForHandle(handle, { kind: 'SECTION_CLICK', targetKey: target })
  return done
}
