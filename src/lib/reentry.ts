/** How long one passkey assertion keeps counseling content open. */
export const REENTRY_WINDOW_MS = 5 * 60 * 1000

/**
 * Whether re-opening this conversation needs a passkey tap.
 *
 * Only suspended threads are gated. The decoy screen defends against someone
 * reading over a shoulder; this defends against someone picking the unlocked
 * phone up afterwards. Everything outside counseling stays open, because the
 * user asked not to be signed out -- a panic must cost them their place on
 * screen, not their session.
 */
export function requiresReentry(
  conversation: { status: string } | null,
  passkeyVerifiedAt: number | null,
  now: number = Date.now()
): boolean {
  if (!conversation) return false
  if (conversation.status !== 'SUSPENDED_BY_USER') return false
  if (passkeyVerifiedAt === null) return true
  // Math.abs so a skewed or forged future timestamp cannot widen the window.
  return Math.abs(now - passkeyVerifiedAt) > REENTRY_WINDOW_MS
}
