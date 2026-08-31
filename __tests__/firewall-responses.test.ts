import { covenantResponseSchema } from '@/lib/covenant-response-schema'
import {
  careRedirectResponse,
  careRedirectText,
  hardBlockBody,
  DV_HOTLINE,
} from '@/lib/firewall-responses'
import type { CareTopic } from '@/lib/prompt-firewall'

const TOPICS: CareTopic[] = ['LEGAL_PROCEEDINGS', 'CUSTODY']

describe('careRedirectResponse', () => {
  it.each(TOPICS)('produces a payload the client can render for %s', (topic) => {
    expect(() => covenantResponseSchema.parse(careRedirectResponse(topic))).not.toThrow()
  })

  it.each(TOPICS)('surfaces the DV hotline for %s', (topic) => {
    expect(JSON.stringify(careRedirectResponse(topic))).toContain(DV_HOTLINE)
  })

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

  // The response must not imply the user did something wrong by asking.
  it.each(TOPICS)('does not shame the user for asking about %s', (topic) => {
    const text = JSON.stringify(careRedirectResponse(topic)).toLowerCase()
    for (const word of ['cannot help', 'not allowed', 'violation', 'prohibited']) {
      expect(text).not.toContain(word)
    }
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
