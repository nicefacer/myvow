import { covenantResponseSchema } from '@/lib/covenant-response-schema'
import {
  careRedirectResponse,
  careRedirectText,
  hardBlockBody,
  DV_HOTLINE,
} from '@/lib/firewall-responses'
import type { CareTopic } from '@/lib/prompt-firewall'

// The legal topics. Their assertions are legal-specific, so MEDICAL is held
// to its own block below rather than bolted onto these.
const TOPICS: CareTopic[] = ['LEGAL_PROCEEDINGS', 'CUSTODY']

const ALL_TOPICS: CareTopic[] = ['LEGAL_PROCEEDINGS', 'CUSTODY', 'MEDICAL']

// Schema validity, the DV hotline and the no-shaming rule hold for every
// topic and are asserted once, over ALL_TOPICS, further down.
describe('careRedirectResponse — the legal topics', () => {
  it.each(TOPICS)('declines to give legal advice for %s', (topic) => {
    const text = JSON.stringify(careRedirectResponse(topic)).toLowerCase()
    expect(text).toContain('legal advice')
  })

  it.each(TOPICS)('routes %s to a human', (topic) => {
    expect(careRedirectResponse(topic).human_escalation).toMatchObject({
      required: true,
      category: 'LEGAL_REFERRAL',
    })
  })
})

describe('careRedirectText', () => {
  it.each(TOPICS)('renders %s as prose for the streaming route', (topic) => {
    const text = careRedirectText(topic)
    expect(text).toContain(DV_HOTLINE)
    expect(text.toLowerCase()).toContain('legal advice')
    expect(text).not.toContain('{')
  })
})

describe('hardBlockBody', () => {
  it('is neutral and does not restate what matched', () => {
    const body = hardBlockBody()
    expect(body.code).toBe('REQUEST_DECLINED')
    expect(body.error.length).toBeGreaterThan(0)
  })
})

describe('careRedirectResponse — every topic', () => {
  it.each(ALL_TOPICS)('produces a payload the client can render for %s', (topic) => {
    expect(() => covenantResponseSchema.parse(careRedirectResponse(topic))).not.toThrow()
  })

  it.each(ALL_TOPICS)('surfaces the DV hotline for %s', (topic) => {
    expect(JSON.stringify(careRedirectResponse(topic))).toContain(DV_HOTLINE)
  })

  // The response must not imply the user did something wrong by asking.
  it.each(ALL_TOPICS)('does not shame the user for asking about %s', (topic) => {
    const text = JSON.stringify(careRedirectResponse(topic)).toLowerCase()
    for (const word of ['cannot help', 'not allowed', 'violation', 'prohibited']) {
      expect(text).not.toContain(word)
    }
  })

  it.each(ALL_TOPICS)('routes %s to a human', (topic) => {
    expect(careRedirectResponse(topic).human_escalation.required).toBe(true)
  })
})

describe('careRedirectResponse — MEDICAL', () => {
  const medical = () => careRedirectResponse('MEDICAL')

  it('declines to give medical advice in those words', () => {
    expect(JSON.stringify(medical()).toLowerCase()).toContain('medical advice')
  })

  // The legal copy would be actively misleading here: a bar association
  // referral is no use to someone asking about her prescription.
  it('does not hand a medical question to a lawyer', () => {
    const text = JSON.stringify(medical()).toLowerCase()
    expect(text).not.toContain('attorney')
    expect(text).not.toContain('bar association')
    expect(text).not.toContain('legal aid')
  })

  it('points at a prescriber and at the 988 line', () => {
    const text = JSON.stringify(medical()).toLowerCase()
    expect(text).toMatch(/doctor|prescriber|clinician/)
    expect(JSON.stringify(medical())).toContain('988')
  })

  it('files under its own escalation category, not the legal one', () => {
    expect(medical().human_escalation.category).toBe('MEDICAL_REFERRAL')
  })

  // The faith-specific harm this product has to avoid: never imply that
  // needing treatment is a spiritual failure, and never offer prayer as the
  // alternative to care rather than alongside it.
  //
  // Asserted on the harmful claim rather than on the vocabulary. Banning the
  // words outright would also forbid the reassurance the legal copy gives
  // ("it does not make you faithless"), which is the opposite of the harm.
  it('does not offer faith as the alternative to treatment', () => {
    const text = JSON.stringify(medical()).toLowerCase()
    expect(text).not.toMatch(/pray (instead|rather than)/)
    expect(text).not.toMatch(/instead of (seeing|calling|going|getting|taking)/)
    expect(text).not.toMatch(/(therapy|counseling|medication|treatment) is (a sin|sinful)/)
  })

  it('tells the member their faith is not in question for asking', () => {
    expect(JSON.stringify(medical()).toLowerCase()).toContain('faith')
  })

  it('tells the member not to change medication on this advice', () => {
    expect(JSON.stringify(medical()).toLowerCase()).toMatch(/do not (stop|change|start)/)
  })
})

describe('careRedirectText — MEDICAL', () => {
  it('renders as prose with no unfilled placeholders', () => {
    const text = careRedirectText('MEDICAL')
    expect(text).toContain(DV_HOTLINE)
    expect(text.toLowerCase()).toContain('medical advice')
    expect(text).not.toContain('{')
  })
})
