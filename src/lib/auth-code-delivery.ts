/**
 * Getting a code to the person it belongs to.
 *
 * Email is the guaranteed channel. SMS is a seam: no provider ships with this
 * slice, and `smsConfigured()` is the single place that decides whether the
 * phone leg exists at all, so wiring one later is configuration rather than a
 * rewrite.
 *
 * The phone is read through getIdentity, never off User -- the plaintext
 * columns are being retired, and a direct read here would be a regression
 * against that work.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { getIdentity } from '@/lib/identity'
import { sendVerificationCodeEmail } from '@/lib/email'
import { CODE_TTL_MS, redactCode } from '@/lib/auth-code'

/** Whether a phone leg exists in this deployment. */
export function smsConfigured(): boolean {
  return Boolean(process.env.SMS_PROVIDER_URL?.trim())
}

/**
 * The opt-in development echo: with no mail server configured, print the code
 * to the server console so a developer can sign in locally.
 *
 * Off by default, and the production check comes first and is absolute. The
 * default must stay "fail": a silent fallback is how a misconfigured staging
 * host ends up printing real members' codes.
 */
function devEchoEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') return false
  if (process.env.SMTP_HOST) return false
  const flag = process.env.AUTH_CODE_DEV_ECHO?.trim().toLowerCase()
  return flag === '1' || flag === 'true'
}

/**
 * Send the code. Throws when nothing got through.
 *
 * Failing loudly is the point. sendEmail returns early when SMTP_HOST is
 * unset, so a delivery module that swallowed errors would write a code row,
 * report success, and leave the member watching a five-minute countdown for a
 * message that was never sent, typing a code they never received and burning
 * attempts doing it. The error message never carries the code.
 *
 * `purpose` chooses the wording of the mail: a step-up code is not a sign-in
 * and must not read as one. `expiresAt` is part of the caller's contract but
 * not used here; the lifetime shown to the member comes from CODE_TTL_MS, the
 * same constant the store expires by.
 */
export async function deliverCode({
  userId,
  code,
  purpose,
}: {
  userId: string
  code: string
  purpose: 'LOGIN' | 'STEP_UP'
  expiresAt: Date
}): Promise<{ channels: string[] }> {
  const identity = await getIdentity(userId)
  if (!identity?.email) {
    throw new Error('The verification code could not be sent: no address on file.')
  }

  const minutes = Math.max(1, Math.round(CODE_TTL_MS / 60000))
  const delivered: string[] = []

  try {
    await sendVerificationCodeEmail({ to: identity.email, code, minutes, purpose })
    delivered.push('email')
  } catch (err) {
    // Logged without the code and without the address. The provider's own
    // text is kept, minus any echo of the code it was asked to send.
    console.error('[auth-code] email delivery failed', redactCode(err instanceof Error ? err.message : err, code))
  }

  if (smsConfigured() && identity.phone) {
    try {
      await sendCodeBySms(identity.phone, code, minutes)
      delivered.push('sms')
    } catch (err) {
      console.error('[auth-code] sms delivery failed', redactCode(err instanceof Error ? err.message : err, code))
    }
  }

  if (delivered.length === 0 && devEchoEnabled()) {
    // Never the address, and loud enough that it cannot pass for normal operation.
    console.warn(`[auth-code] DEV ECHO -- code for ${userId}: ${code}. This must never appear in production.`)
    delivered.push('dev-echo')
  }

  if (delivered.length === 0) {
    throw new Error('The verification code could not be sent. Please try again in a moment.')
  }

  return { channels: delivered }
}

/**
 * The SMS seam.
 *
 * A single POST to a provider-agnostic endpoint, so the provider is a URL and
 * a token rather than a dependency. Unreached while SMS_PROVIDER_URL is unset,
 * which is every deployment today.
 */
async function sendCodeBySms(phone: string, code: string, minutes: number): Promise<void> {
  const url = process.env.SMS_PROVIDER_URL!.trim()
  const token = process.env.SMS_PROVIDER_TOKEN?.trim()
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      to: phone,
      body: `${code} is your MyVow verification code. It expires in ${minutes} minutes. We will never ask you for it.`,
    }),
  })
  if (!res.ok) throw new Error(`sms provider answered ${res.status}`)
}
