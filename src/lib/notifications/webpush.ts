/**
 * Web Push sender with lazy VAPID configuration.
 *
 * Reads VAPID_SUBJECT, VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY from the
 * environment on first use. Push is simply "not configured" (never an error)
 * when any of the three is missing. Generate keys once with
 * `npx web-push generate-vapid-keys`; never commit them.
 */
import webpush from 'web-push'

/** Undelivered pushes expire after a day; a stale ping is worse than none. */
const PUSH_TTL_SECONDS = 60 * 60 * 24
/** Never let one slow push service hold up a notify() call. */
const PUSH_TIMEOUT_MS = 10_000

let initialised = false

function readEnv(): { subject: string; publicKey: string; privateKey: string } | null {
  const subject = process.env.VAPID_SUBJECT
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!subject || !publicKey || !privateKey) return null
  return { subject, publicKey, privateKey }
}

function ensureInit(): boolean {
  const env = readEnv()
  if (!env) return false
  if (!initialised) {
    webpush.setVapidDetails(env.subject, env.publicKey, env.privateKey)
    initialised = true
  }
  return true
}

export function isPushConfigured(): boolean {
  return readEnv() !== null
}

export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}

/**
 * Sends one push. Never throws. `gone` is true when the push service says the
 * subscription no longer exists (404/410) so the caller can prune it.
 */
export async function sendPush(
  sub: PushTarget,
  payload: object
): Promise<{ ok: boolean; gone: boolean }> {
  try {
    if (!ensureInit()) return { ok: false, gone: false }
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: PUSH_TTL_SECONDS, timeout: PUSH_TIMEOUT_MS }
    )
    return { ok: true, gone: false }
  } catch (err) {
    const status = (err as { statusCode?: number } | null)?.statusCode
    // Status only: never the payload or endpoint (the endpoint is a bearer URL).
    console.warn(`[push] send failed${status ? ` (status ${status})` : ''}`)
    return { ok: false, gone: status === 404 || status === 410 }
  }
}
