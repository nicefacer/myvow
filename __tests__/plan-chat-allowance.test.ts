/**
 * Plan cards may not promise more chat than the chat route allows.
 *
 * The enforced caps are FREE 12 and STANDER 80 messages per rolling 3 hours,
 * MIRACLE unlimited (src/lib/chatrestore/caps.ts). Cards once said Stander was
 * "unlimited" and Free got "200 messages per month"; both were false.
 */
import { MATRIMONY_TIERS, MYVOW_AI_TIERS } from '@/lib/pricing'
import { PLAN_MESSAGE_CAP, chatAllowanceLabel } from '@/lib/chatrestore/caps'

describe('chat allowance copy', () => {
  it('states each capped plan with its real cap', () => {
    expect(chatAllowanceLabel('FREE')).toBe('12 ChatRestore messages every 3 hours')
    expect(chatAllowanceLabel('STANDER')).toBe('80 ChatRestore messages every 3 hours')
    expect(chatAllowanceLabel('MIRACLE')).toMatch(/^Unlimited/)
    expect(PLAN_MESSAGE_CAP.MIRACLE).toBeNull()
  })

  it.each([
    ['ministry membership cards', MATRIMONY_TIERS],
    ['ChatRestore cards', MYVOW_AI_TIERS],
  ])('%s: only Miracle Mirror says unlimited, and every plan names its allowance', (_name, tiers) => {
    for (const tier of tiers) {
      const text = tier.features.join(' | ')
      expect(text).toContain(chatAllowanceLabel(tier.id))
      if (tier.id !== 'MIRACLE') expect(text).not.toMatch(/unlimited/i)
      expect(text).not.toMatch(/per month/i)
    }
  })
})
