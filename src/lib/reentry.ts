/**
 * Conversation states that require a verification code before the chat
 * reopens.
 *
 * The panic control and the safety lock are different decisions -- one the
 * user's, one the system's -- but they close the same door and the same key
 * opens it.
 */
export const LOCKED_STATUSES = ['SUSPENDED_BY_USER', 'LOCKED_BY_SAFETY']

/** How long one verification keeps counseling content open. */
export const REENTRY_WINDOW_MS = 5 * 60 * 1000

/**
 * Whether re-opening this conversation needs a fresh code.
 *
 * Only closed threads are gated -- hidden by the panic control, or locked by
 * the safety pipeline. The decoy screen defends against someone reading over
 * a shoulder; this defends against someone picking the unlocked phone up
 * afterwards. Everything outside counseling stays open, because the user asked
 * not to be signed out -- a panic must cost them their place on screen, not
 * their session.
 *
 * Reads the STEP-UP stamp, never the login one. A remembered browser satisfies
 * the login factor, and if that were enough here then fleeing a screen would
 * cost the member nothing on the very device she fled it on.
 */
export function requiresReentry(
  conversation: { status: string } | null,
  stepUpVerifiedAt: number | null,
  now: number = Date.now()
): boolean {
  if (!conversation) return false
  if (!LOCKED_STATUSES.includes(conversation.status)) return false
  if (stepUpVerifiedAt === null) return true
  // Math.abs so a skewed or forged future timestamp cannot widen the window.
  return Math.abs(now - stepUpVerifiedAt) > REENTRY_WINDOW_MS
}
