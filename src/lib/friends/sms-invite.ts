/**
 * Slice 14 Task 2: pure builder for a device `sms:` deep link used by the
 * Contact Picker invite flow in FriendsHub. Recipients are joined with `,`
 * and the body is URL-encoded with the `?&body=` separator form, which both
 * iOS Messages and Android's default SMS app accept -- so we don't need to
 * branch on platform. No side effects, nothing sent to the server.
 */
export function buildSmsInviteHref(numbers: string[], body: string): string {
  const recipients = numbers.join(',')
  return `sms:${recipients}?&body=${encodeURIComponent(body)}`
}
