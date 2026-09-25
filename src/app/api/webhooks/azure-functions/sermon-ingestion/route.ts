import { NextResponse } from 'next/server'
import {
  verifyWebhookSignature,
  consumeWebhookNonce,
} from '@/lib/webhooks/signed-request'
import {
  applyAzureSermonUpdate,
  azureSermonUpdateSchema,
  WEBHOOK_SOURCE,
  MAX_TRANSCRIPT_CHARS,
} from '@/lib/sermons/azure-pipeline'

/**
 * Status reports from the Azure Functions sermon pipeline.
 *
 * Order matters and is deliberate: size, then signature and freshness over
 * the raw bytes, then the nonce, and only then is the body parsed. Nothing a
 * caller without the secret sends is ever parsed or reaches the database.
 *
 * Idempotent: a repeated or out-of-order report changes nothing (see
 * applyAzureSermonUpdate). A replay of the same signed request is refused
 * outright by its nonce.
 *
 * Errors never echo internal detail. A 500 says only that it failed; the
 * cause goes to the server log.
 */

// A transcript can use up to 4 bytes per character, plus the envelope.
const MAX_BODY_BYTES = MAX_TRANSCRIPT_CHARS * 4 + 16 * 1024

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large.' }, { status: 413 })
  }

  let rawBody: Buffer
  try {
    rawBody = Buffer.from(await request.arrayBuffer())
  } catch {
    return NextResponse.json({ error: 'Unreadable body.' }, { status: 400 })
  }
  if (rawBody.byteLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large.' }, { status: 413 })
  }

  const verdict = verifyWebhookSignature({
    secret: process.env.AZURE_FUNCTION_WEBHOOK_SECRET,
    headers: request.headers,
    rawBody,
    nowSeconds: Math.floor(Date.now() / 1000),
  })
  if (!verdict.ok) {
    if (verdict.status === 503) console.error('[azure-webhook] AZURE_FUNCTION_WEBHOOK_SECRET is unset or too short')
    return NextResponse.json({ error: verdict.reason }, { status: verdict.status })
  }

  try {
    const fresh = await consumeWebhookNonce({
      source: WEBHOOK_SOURCE,
      nonce: verdict.nonce,
      timestamp: verdict.timestamp,
    })
    if (!fresh) {
      return NextResponse.json({ error: 'Request already processed.' }, { status: 409 })
    }

    let json: unknown
    try {
      json = JSON.parse(rawBody.toString('utf8'))
    } catch {
      return NextResponse.json({ error: 'Body is not JSON.' }, { status: 400 })
    }
    const parsed = azureSermonUpdateSchema.safeParse(json)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid body.' }, { status: 400 })
    }

    const outcome = await applyAzureSermonUpdate(parsed.data)
    return NextResponse.json(outcome.body, { status: outcome.http })
  } catch (err) {
    console.error('[azure-webhook] failed', err instanceof Error ? err.message : 'unknown error')
    return NextResponse.json({ error: 'Internal error.' }, { status: 500 })
  }
}
