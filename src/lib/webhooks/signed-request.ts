/**
 * HMAC-signed webhook requests from our own services.
 *
 * Stripe's webhook authenticates with a signature over timestamp and body
 * (`constructEvent`); the cron routes use a bearer secret. A bearer secret is
 * not enough for a caller on the public internet: a captured request can be
 * replayed forever, and a proxy that logs headers has logged the credential
 * itself. So this follows Stripe's shape and adds a nonce:
 *
 *   X-MyVow-Timestamp  unix seconds
 *   X-MyVow-Nonce      16-128 chars of [A-Za-z0-9_-], unique per request
 *   X-MyVow-Signature  v1=<hex HMAC-SHA256(secret, "v1:" ts ":" nonce ":" body)>
 *
 * The signature covers the raw body bytes, so the body is verified before it
 * is parsed. A request outside the time window is refused, and a nonce seen
 * inside the window is refused (see consumeWebhookNonce), which together
 * reject every replay. The same construction is implemented in
 * azure_functions/sermon_ingestion/webhook_client.py; a shared test vector in
 * both test suites keeps them in step.
 */
import { createHmac, timingSafeEqual } from 'crypto'
import { prisma } from '@/lib/prisma'

export const SIGNATURE_VERSION = 'v1'
export const TIMESTAMP_HEADER = 'x-myvow-timestamp'
export const NONCE_HEADER = 'x-myvow-nonce'
export const SIGNATURE_HEADER = 'x-myvow-signature'

/** How far a request's clock may be from ours, either way. */
export const TIMESTAMP_TOLERANCE_SECONDS = 300
/** A shorter secret is refused outright rather than accepted weakly. */
export const MIN_SECRET_LENGTH = 32

const NONCE_RE = /^[A-Za-z0-9_-]{16,128}$/
const TIMESTAMP_RE = /^[0-9]{1,12}$/
const SIGNATURE_RE = /^v1=([0-9a-f]{64})$/

export function signWebhookBody(input: {
  secret: string
  timestamp: number
  nonce: string
  body: string | Buffer
}): string {
  const mac = createHmac('sha256', input.secret)
  mac.update(`${SIGNATURE_VERSION}:${input.timestamp}:${input.nonce}:`)
  mac.update(typeof input.body === 'string' ? Buffer.from(input.body, 'utf8') : input.body)
  return `${SIGNATURE_VERSION}=${mac.digest('hex')}`
}

export type SignatureVerdict =
  | { ok: true; nonce: string; timestamp: number }
  | { ok: false; status: 401 | 503; reason: string }

/**
 * Checks a request's signature and freshness. Does not consume the nonce.
 *
 * Reasons are for the server log and for the caller; none of them says which
 * part of a signature was wrong, and none includes the secret or the
 * expected value.
 */
export function verifyWebhookSignature(input: {
  secret: string | undefined
  headers: Headers
  rawBody: Buffer
  nowSeconds: number
}): SignatureVerdict {
  const secret = input.secret ?? ''
  if (secret.length < MIN_SECRET_LENGTH) {
    // Fail closed. An unset secret must never compare equal to anything.
    return { ok: false, status: 503, reason: 'Webhook secret is not configured.' }
  }

  const ts = input.headers.get(TIMESTAMP_HEADER) ?? ''
  const nonce = input.headers.get(NONCE_HEADER) ?? ''
  const sig = input.headers.get(SIGNATURE_HEADER) ?? ''
  const sigMatch = SIGNATURE_RE.exec(sig)
  if (!TIMESTAMP_RE.test(ts) || !NONCE_RE.test(nonce) || !sigMatch) {
    return { ok: false, status: 401, reason: 'Missing or malformed signature headers.' }
  }

  const timestamp = Number(ts)
  if (Math.abs(input.nowSeconds - timestamp) > TIMESTAMP_TOLERANCE_SECONDS) {
    return { ok: false, status: 401, reason: 'Request timestamp is outside the allowed window.' }
  }

  const expected = Buffer.from(
    signWebhookBody({ secret, timestamp, nonce, body: input.rawBody }).slice(3),
    'hex'
  )
  const given = Buffer.from(sigMatch[1], 'hex')
  // Both are 32 bytes by construction (the regex fixes the length), which
  // timingSafeEqual requires; the length check is kept so that stays true.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, status: 401, reason: 'Invalid signature.' }
  }
  return { ok: true, nonce, timestamp }
}

/**
 * Records a nonce, returning false if it was already used.
 *
 * The unique index does the work, so two concurrent deliveries of the same
 * request cannot both pass. Rows are kept a little past the time window --
 * after that the timestamp check alone refuses a replay -- and expired rows
 * are pruned as new ones arrive, so the table stays small without a job.
 */
export async function consumeWebhookNonce(input: {
  source: string
  nonce: string
  timestamp: number
}): Promise<boolean> {
  const expiresAt = new Date((input.timestamp + 2 * TIMESTAMP_TOLERANCE_SECONDS) * 1000)
  await prisma.webhookNonce.deleteMany({ where: { expiresAt: { lt: new Date() } } })
  try {
    await prisma.webhookNonce.create({
      data: { source: input.source, nonce: input.nonce, expiresAt },
    })
    return true
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002') return false
    throw err
  }
}
