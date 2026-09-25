import { callbackQuery } from '@/lib/callback-url'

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
 *
 * `from` is where the member was when they were stopped. It is only used by
 * the codes that send them somewhere they must come back from, and it is
 * validated rather than trusted: a redirect assembled out of an
 * attacker-supplied value is an open redirect wearing our own domain.
 */
export function gateRedirect(
  payload: { code?: string } | null | undefined,
  from?: string | null
): string | null {
  if (payload?.code === 'CONSENT_REQUIRED') return '/chatrestore/consent'
  // Both destinations here are ChatRestore's, hardcoded from when ChatRestore
  // was the only caller. They are still correct for it and wrong for anyone
  // else, and DisclosureGate now routes counseling refusals through this
  // function.
  //
  // That is inert today only because /api/counseling/consent's 401 carries no
  // `code` at all -- it is a bare `{ error }`, so it falls through to null and
  // the member sees the server's own wording. The moment someone tidies that
  // 401 into the `{ code, error }` shape every other route uses, a signed-out
  // member who was booking a therapist signs in and lands in the AI chat, on a
  // page they never asked for, with the booking abandoned.
  //
  // The fix when that day comes is to thread the caller's own destination
  // through, the way NPP_REQUIRED below already does with `from`. Adding the
  // code to that 401 without doing so is the breaking change.
  if (payload?.code === 'AUTH_REQUIRED') return '/auth/c/login?callbackUrl=/chatrestore/chat'
  // The clinical notice gate. Without this the refusal fell through to null
  // and the only caller rendered it as an error: a member was told to read a
  // notice, given no link to it, and shown the same sentence again every time
  // they pressed the button.
  if (payload?.code === 'NPP_REQUIRED') {
    return `/privacy-notice?callbackUrl=${callbackQuery(from, '/counseling')}`
  }
  // BAA_REQUIRED is deliberately absent. A counselor with no business
  // associate agreement is ours and theirs to fix; the member has done nothing
  // and there is no page that would help them. Sending them to a document to
  // sign would tell them they are the problem.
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
