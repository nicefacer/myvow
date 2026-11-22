/**
 * Chatwoot identity validation.
 *
 * When the Website inbox has "Enforce user identity validation" switched on,
 * Chatwoot accepts `setUser(identifier, ...)` only with an `identifier_hash`:
 * HMAC-SHA256 of the identifier, keyed with the inbox's HMAC token, hex
 * encoded. Computed here on the server, so the token never reaches a browser
 * and a visitor cannot attach themselves to another member's conversations by
 * guessing an id.
 *
 * The identifier is the MyVow user id -- an opaque cuid -- and never the email
 * address, so the value that keys a conversation reveals nothing on its own.
 */
import { createHmac } from 'crypto'

export function chatwootIdentifierHash(identifier: string, hmacToken: string): string {
  return createHmac('sha256', hmacToken).update(identifier).digest('hex')
}
