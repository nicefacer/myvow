/**
 * Where a blocked chat caller should be sent, if anywhere.
 *
 * The chat route refuses a caller it cannot serve with a machine-readable
 * code, and two clients read those replies: ChatInterface and the AI
 * Workspace. They disagreed. ChatInterface routed a missing disclosure to the
 * consent page and an expired session to sign-in; Workspace threw on any
 * non-OK status, so those two, a rate limit, an over-long message, a firewall
 * block and a server error all rendered as the same sentence -- "That message
 * did not go through. Please try again." That told the member nothing they
 * could act on, and it hid the cause from anyone debugging it afterwards.
 *
 * Returning null means: do not navigate, show the server's own wording. A rate
 * limit, a length refusal and a care redirect each carry a message written for
 * the person reading it, and sending them to another page would throw that
 * away.
 */
export function gateRedirect(
  payload: { code?: string } | null | undefined
): string | null {
  if (payload?.code === 'CONSENT_REQUIRED') return '/chatrestore/consent'
  if (payload?.code === 'AUTH_REQUIRED') return '/auth/c/login?callbackUrl=/chatrestore/chat'
  return null
}

/**
 * A refusal whose wording came from the chat route and is meant for the member.
 *
 * The distinction matters because the send handler's catch also sees failures
 * that are not refusals -- a dropped connection, a body that would not parse --
 * and their messages are written for a developer. Showing "Unexpected token <
 * in JSON" to someone mid-crisis is worse than the generic line, so only an
 * error of this type is ever rendered.
 */
export class ChatGateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ChatGateError'
  }
}
