/**
 * The newsletter: the footer's "Stay Connected" form, end to end.
 *
 * Double opt-in. Submitting an address sends one confirmation email; only the
 * click in that email adds the address to the Mailtrap contact list. Without
 * the second step anyone could subscribe anyone, and the first thing a
 * stranger's inbox would hear from MyVow is marketing they never asked for --
 * which is also exactly what gets a sending domain's reputation marked down.
 *
 * The list itself lives in Mailtrap (MAILTRAP_NEWSLETTER_LIST_ID), not in our
 * database. Campaigns are written and sent from Mailtrap's Email Campaigns,
 * which owns unsubscribes: every bulk message carries a one-click unsubscribe
 * link and header, and an unsubscribed address is suppressed by Mailtrap.
 * Nothing here has to remember who left.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { MailtrapClient } from 'mailtrap'
import { consumeToken, createToken, peekToken } from '@/lib/tokens'
import { sendNewsletterConfirmationEmail } from '@/lib/email'
import { mailtrapClient, newsletterConfigured, newsletterListId } from '@/lib/mailtrap'
import { mainSiteHref } from '@/lib/site-urls'

export const NEWSLETTER_CONFIRM_PATH = '/newsletter/confirm'

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase()
}

export type SubscribeOutcome = 'sent' | 'unavailable'

/** Step one: email a confirmation link. Adds nobody to anything. */
export async function requestNewsletterSubscription(email: string): Promise<SubscribeOutcome> {
  if (!newsletterConfigured()) return 'unavailable'
  const address = normaliseEmail(email)
  const token = await createToken('newsletter-confirm', address)
  const confirmUrl = mainSiteHref(`${NEWSLETTER_CONFIRM_PATH}?token=${encodeURIComponent(token)}`)
  await sendNewsletterConfirmationEmail({ to: address, confirmUrl })
  return 'sent'
}

export type ConfirmOutcome = 'confirmed' | 'invalid' | 'unavailable'

/**
 * Step two: the click. Adds the address to the list, then burns the token.
 *
 * In that order on purpose: if Mailtrap is down, the token survives and the
 * same link works when they try again, instead of being spent on a
 * subscription that never happened.
 */
export async function confirmNewsletterSubscription(token: string): Promise<ConfirmOutcome> {
  if (!newsletterConfigured()) return 'unavailable'
  const email = await peekToken('newsletter-confirm', token)
  if (!email) return 'invalid'
  await addToNewsletterList(email)
  await consumeToken('newsletter-confirm', token)
  return 'confirmed'
}

type ContactsClient = Pick<MailtrapClient, 'contacts'>

/**
 * Creates the contact on the newsletter list, or -- when the address is
 * already a contact -- adds the list to it and marks it subscribed again.
 *
 * Re-subscribing someone who once unsubscribed is right here and only here:
 * they have just clicked a confirmation link sent to that very inbox, which is
 * fresh, explicit consent. Nothing else in the codebase may set
 * `unsubscribed: false`.
 */
export async function addToNewsletterList(
  email: string,
  client: ContactsClient | null = mailtrapClient()
): Promise<void> {
  const listId = newsletterListId()
  if (!client || !listId) throw new Error('The newsletter list is not configured')
  const address = normaliseEmail(email)
  const fields = { source: 'myvow-footer' }

  try {
    await client.contacts.create({ email: address, list_ids: [listId], fields, unsubscribed: false })
  } catch (createError) {
    // Mailtrap answers 422 for an address that is already a contact. Rather
    // than parse an error body whose shape the API does not keep consistent,
    // try the update; if that fails too, the create error is the one to report.
    try {
      await client.contacts.update(address, {
        email: address,
        list_ids_included: [listId],
        unsubscribed: false,
      })
    } catch {
      throw createError
    }
  }
}
