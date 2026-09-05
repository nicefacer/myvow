import { verifyResponse, sanitiseResponse, WORDING_THRESHOLD } from '@/lib/scripture/verify'

const EPH_525 =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'

const verses = new Map([['Ephesians 5:25', EPH_525]])

function response(over: Record<string, unknown> = {}) {
  return {
    acknowledgement: 'I hear you.',
    biblical_principle: 'Sacrificial love',
    scripture_references: [] as string[],
    scripture_explanation: '',
    personalised_prayer: '',
    practical_assignment: '',
    ...over,
  }
}

// Ported from the supplied Python suite. Its fourth case ended in
// `self.True = result["pass_validation"]` -- an assignment, not an assertion,
// so it verified nothing. Here it is a real assertion.
describe('ported source-suite cases', () => {
  it('passes a permitted citation on a clean path', () => {
    const result = verifyResponse({
      response: response({
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Husbands, love your wives, to build mutual respect.',
      }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(true)
    expect(result.violations).toEqual([])
  })

  it('rejects a citation the context never supplied', () => {
    const result = verifyResponse({
      response: response({
        scripture_explanation:
          'According to Ephesians 5:25, you must obey every strict financial command.',
      }),
      allowlist: [],
      verses: new Map(),
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unlisted_citation')
    expect(result.violations[0].citation).toBe('Ephesians 5:25')
  })

  it('rejects a permitted reference carrying fabricated wording', () => {
    const result = verifyResponse({
      response: response({
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation:
          'Ephesians 5:25 says "you must obey every strict financial command".',
      }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('wording_mismatch')
  })
})

describe('allowlist enforcement', () => {
  it('catches a compact-ordinal citation used to evade the allowlist', () => {
    const result = verifyResponse({
      response: response({
        scripture_explanation: 'As 1Co 13:4 says "you must obey every financial command".',
      }),
      allowlist: [],
      verses: new Map(),
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unlisted_citation')
    expect(result.violations[0].citation).toBe('1 Corinthians 13:4')
  })

  it('accepts a faithful partial quote', () => {
    const result = verifyResponse({
      response: response({
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Paul writes "Husbands, love your wives".',
      }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(true)
  })

  it('scans every free-text field, not just the explanation', () => {
    const result = verifyResponse({
      response: response({ personalised_prayer: 'Father, as Colossians 3:13 teaches, help me.' }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].field).toBe('personalised_prayer')
  })

  it('does not flag an unquoted paraphrase of a permitted verse', () => {
    const result = verifyResponse({
      response: response({
        scripture_explanation: 'Ephesians 5:25 calls husbands to a costly, self-giving love.',
      }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(true)
  })

  it('passes a response with no citations at all', () => {
    expect(verifyResponse({ response: response(), allowlist: [], verses: new Map() }).ok).toBe(true)
  })

  // Corpus down: the allowlist still governs, so a fabricated reference is
  // still caught. Only the wording check degrades.
  it('still enforces the allowlist when the corpus is unavailable', () => {
    const fabricated = verifyResponse({
      response: response({ scripture_explanation: 'See Colossians 3:13.' }),
      allowlist: ['Ephesians 5:25'],
      verses: new Map(),
    })
    expect(fabricated.ok).toBe(false)

    const permitted = verifyResponse({
      response: response({ scripture_explanation: 'See Ephesians 5:25 "anything at all".' }),
      allowlist: ['Ephesians 5:25'],
      verses: new Map(),
    })
    expect(permitted.ok).toBe(true)
  })

  it('exposes the wording threshold as a named constant', () => {
    expect(WORDING_THRESHOLD).toBeGreaterThan(0)
    expect(WORDING_THRESHOLD).toBeLessThan(1)
  })
})

describe('sanitiseResponse', () => {
  it('empties scripture fields when there is a violation', () => {
    const original = response({
      scripture_references: ['Ephesians 5:25'],
      scripture_explanation: 'Ephesians 5:25 says "invented words".',
    })
    const cleaned = sanitiseResponse(original, [
      { kind: 'wording_mismatch', citation: 'Ephesians 5:25', field: 'scripture_explanation' },
    ])
    expect(cleaned.scripture_references).toEqual([])
    expect(cleaned.scripture_explanation).toBe('')
  })

  it('leaves the pastoral guidance intact', () => {
    const original = response({
      acknowledgement: 'I hear you.',
      scripture_references: ['Ephesians 5:25'],
    })
    const cleaned = sanitiseResponse(original, [
      { kind: 'unlisted_citation', citation: 'Ephesians 5:25', field: 'scripture_references' },
    ])
    expect(cleaned.acknowledgement).toBe('I hear you.')
  })

  it('returns the response untouched when there are no violations', () => {
    const original = response({ scripture_references: ['Ephesians 5:25'] })
    expect(sanitiseResponse(original, [])).toEqual(original)
  })
})
