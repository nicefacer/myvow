/**
 * @jest-environment node
 */
jest.mock('@/lib/tokens', () => ({
  createToken: jest.fn(async () => 'a'.repeat(64)),
  peekToken: jest.fn(),
  consumeToken: jest.fn(async () => null),
}))
jest.mock('@/lib/email', () => ({ sendNewsletterConfirmationEmail: jest.fn() }))
const create = jest.fn()
const update = jest.fn()
jest.mock('@/lib/mailtrap', () => ({
  mailtrapClient: jest.fn(() => ({ contacts: { create, update } })),
  newsletterConfigured: jest.fn(() => true),
  newsletterListId: jest.fn(() => 7),
}))

import { createToken, consumeToken, peekToken } from '@/lib/tokens'
import { sendNewsletterConfirmationEmail } from '@/lib/email'
import { newsletterConfigured } from '@/lib/mailtrap'
import {
  addToNewsletterList,
  confirmNewsletterSubscription,
  requestNewsletterSubscription,
} from '@/lib/newsletter'

/**
 * The newsletter is double opt-in: the form sends a link, and only the click
 * adds the address to the Mailtrap list. These are that rule as cases.
 */
beforeEach(() => {
  jest.clearAllMocks()
  ;(newsletterConfigured as jest.Mock).mockReturnValue(true)
  create.mockResolvedValue({})
  update.mockResolvedValue({})
})

describe('requestNewsletterSubscription', () => {
  it('emails a confirmation link and adds nobody to anything', async () => {
    expect(await requestNewsletterSubscription('  Mary@Example.Invalid ')).toBe('sent')
    expect(createToken).toHaveBeenCalledWith('newsletter-confirm', 'mary@example.invalid')
    const { to, confirmUrl } = (sendNewsletterConfirmationEmail as jest.Mock).mock.calls[0][0]
    expect(to).toBe('mary@example.invalid')
    expect(confirmUrl).toMatch(/\/newsletter\/confirm\?token=a{64}$/)
    expect(create).not.toHaveBeenCalled()
  })

  it('reports unavailable, and sends nothing, when the list is not configured', async () => {
    ;(newsletterConfigured as jest.Mock).mockReturnValue(false)
    expect(await requestNewsletterSubscription('m@example.invalid')).toBe('unavailable')
    expect(sendNewsletterConfirmationEmail).not.toHaveBeenCalled()
  })
})

describe('confirmNewsletterSubscription', () => {
  it('adds the address to the list, then burns the token', async () => {
    ;(peekToken as jest.Mock).mockResolvedValue('m@example.invalid')
    expect(await confirmNewsletterSubscription('t')).toBe('confirmed')
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'm@example.invalid', list_ids: [7], unsubscribed: false })
    )
    expect(consumeToken).toHaveBeenCalledWith('newsletter-confirm', 't')
  })

  // A Mailtrap outage must leave the link working for a retry.
  it('keeps the token when Mailtrap fails', async () => {
    ;(peekToken as jest.Mock).mockResolvedValue('m@example.invalid')
    create.mockRejectedValue(new Error('down'))
    update.mockRejectedValue(new Error('down'))
    await expect(confirmNewsletterSubscription('t')).rejects.toThrow('down')
    expect(consumeToken).not.toHaveBeenCalled()
  })

  it('rejects an unknown or expired token without touching Mailtrap', async () => {
    ;(peekToken as jest.Mock).mockResolvedValue(null)
    expect(await confirmNewsletterSubscription('t')).toBe('invalid')
    expect(create).not.toHaveBeenCalled()
  })
})

describe('addToNewsletterList', () => {
  it('adds an existing contact to the list and resubscribes it after a fresh confirmation', async () => {
    create.mockRejectedValue(new Error('422 already exists'))
    await addToNewsletterList('m@example.invalid')
    expect(update).toHaveBeenCalledWith('m@example.invalid', {
      email: 'm@example.invalid',
      list_ids_included: [7],
      unsubscribed: false,
    })
  })

  it('reports the create error when the update fails too', async () => {
    create.mockRejectedValue(new Error('create failed'))
    update.mockRejectedValue(new Error('update failed'))
    await expect(addToNewsletterList('m@example.invalid')).rejects.toThrow('create failed')
  })
})
