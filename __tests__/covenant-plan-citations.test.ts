import { keepIfCitationFree } from '@/lib/covenant-plan'

/**
 * The 7-day plan is personalised by a model with no retrieval behind it, so
 * there is no allowlist and nothing to check a citation against. Its only
 * guardrail used to be a line in the prompt asking the model not to contradict
 * the day's reference -- a polite request to a language model, which is the
 * arrangement the scripture guardrail exists to replace.
 *
 * These three fields render in the same card as the day's verse, so a citation
 * invented here reads as scripture.
 */
describe('keepIfCitationFree', () => {
  it('keeps the model rewrite when it cites nothing', () => {
    expect(keepIfCitationFree('Notice one kind thing he did today.', 'TEMPLATE')).toBe(
      'Notice one kind thing he did today.'
    )
  })

  it('falls back to the template when the model cites scripture', () => {
    expect(keepIfCitationFree('Read Genesis 3:16 together tonight.', 'TEMPLATE')).toBe('TEMPLATE')
  })

  it('falls back on a misspelt, unresolvable citation too', () => {
    expect(keepIfCitationFree('As Genesys 1:1 reminds us, begin again.', 'TEMPLATE')).toBe('TEMPLATE')
  })

  it('does not mistake an appointment for a citation', () => {
    expect(keepIfCitationFree('Meet him Tuesday 7:30 to talk.', 'TEMPLATE')).toBe(
      'Meet him Tuesday 7:30 to talk.'
    )
  })

  it('uses the template when the model returned nothing', () => {
    expect(keepIfCitationFree(undefined, 'TEMPLATE')).toBe('TEMPLATE')
  })

  it('still truncates to 240 characters', () => {
    expect(keepIfCitationFree('x'.repeat(300), 'TEMPLATE')).toHaveLength(240)
  })
})
