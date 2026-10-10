import { NextRequest, NextResponse } from 'next/server'
import { EgressStatus, WebhookReceiver } from 'livekit-server-sdk'
import { isLiveKitConfigured } from '@/lib/livekit/livekit'
import { finalizeRecording } from '@/lib/testimonials/egress'
import { finalizePrayerRecording } from '@/lib/prayer/egress'

export const dynamic = 'force-dynamic'

/**
 * LiveKit webhook (Slice 18c). Its job is to finalize a live-testimonial
 * recording when the egress completes. The request is authenticated by the
 * signed Authorization header, which WebhookReceiver verifies against the RAW
 * body string -- so the body is read with text(), never json(). A bad or absent
 * signature is a 401 and nothing is finalized.
 *
 * Verified events we ignore, and a successful finalize, get a 200. If
 * finalizeRecording THROWS we answer 500: LiveKit redelivers on non-2xx, and
 * finalize is idempotent (its atomic claim + create is one transaction that
 * rolls back on failure), so the retry is safe and no recording is lost.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export async function POST(req: NextRequest) {
  // Unconfigured deployments acknowledge and do nothing (no throw).
  if (!isLiveKitConfigured()) return new NextResponse(null, { status: 200 })

  const body = await req.text()
  const authHeader = req.headers.get('authorization') ?? undefined

  let event: Awaited<ReturnType<WebhookReceiver['receive']>>
  try {
    const receiver = new WebhookReceiver(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!)
    event = await receiver.receive(body, authHeader)
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  const info = event.egressInfo
  const ended =
    event.event === 'egress_ended' ||
    (event.event === 'egress_updated' && info?.status === EgressStatus.EGRESS_COMPLETE)

  if (ended && info) {
    // Route by room name: each feature names its LiveKit room with its own
    // prefix. If roomName is missing or matches neither prefix we cannot be
    // sure which feature owns the egress, so fall back to BOTH finalizers --
    // each looks the session up by egressId and returns quietly on a miss.
    const roomName = info.roomName ?? ''
    try {
      if (roomName.startsWith('testimonial-')) {
        await finalizeRecording(info)
      } else if (roomName.startsWith('prayer-')) {
        await finalizePrayerRecording(info)
      } else {
        await finalizeRecording(info)
        await finalizePrayerRecording(info)
      }
    } catch (err) {
      console.warn('[livekit-webhook] finalize failed', {
        egressId: info.egressId,
        error: err instanceof Error ? err.name : 'unknown',
      })
      return NextResponse.json({ error: 'Finalize failed' }, { status: 500 })
    }
  }

  return NextResponse.json({ received: true })
}
