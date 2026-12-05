import { verifyAndSanitiseTurn } from '@/lib/scripture/turn'

const EPH =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'
const ALLOW = ['Ephesians 5:25']
const lookupOk = async () => new Map([['Ephesians 5:25', EPH]])

describe('the model produced nothing usable', () => {
  // Strict decoding rejects the schema, or generation fails. ai returns an
  // undefined object. Sending nothing is right; sending unverified text is not.
  it.each([undefined, null])('refuses the turn and records why (%p)', async (object) => {
    const result = await verifyAndSanitiseTurn({ object, allowlist: ALLOW, lookupVerses: lookupOk })
    expect(result.persisted).toBeNull()
    expect(result.events).toEqual([{ verdictKind: 'model_output', ruleId: 'schema_rejected' }])
  })
})

describe('a clean turn', () => {
  it('passes through untouched and records nothing', async () => {
    const object = {
      acknowledgement: 'I hear you.',
      scripture_references: ['Ephesians 5:25'],
      scripture_explanation: 'Paul writes "Husbands, love your wives".',
    }
    const result = await verifyAndSanitiseTurn({ object, allowlist: ALLOW, lookupVerses: lookupOk })
    expect(result.persisted).toEqual(object)
    expect(result.violations).toEqual([])
    expect(result.events).toEqual([])
  })
})

describe('a turn with a violation', () => {
  it('is sanitised, and each violation is recorded', async () => {
    const object = { scripture_explanation: 'As Genesis 1:1 reminds us, beginnings matter.' }
    const result = await verifyAndSanitiseTurn({ object, allowlist: ALLOW, lookupVerses: lookupOk })
    expect(result.persisted).not.toBeNull()
    expect(result.violations).toHaveLength(1)
    expect(result.events).toEqual([
      { verdictKind: 'scripture_integrity', ruleId: 'scripture.unlisted_citation' },
    ])
  })
})

describe("a misquote repeated from the church's sermon", () => {
  // Cut like any other, and named apart so the event points at the
  // transcript that needs correcting rather than at the model.
  it('is cut and recorded as the sermon\'s', async () => {
    const object = {
      scripture_explanation:
        'Hold on. Ephesians 5:25 says "husbands rule over your wives even as Christ ruled the assembly". Rest.',
    }
    const result = await verifyAndSanitiseTurn({
      object,
      allowlist: ALLOW,
      lookupVerses: lookupOk,
      sermonText: 'Paul said husbands rule over your wives even as Christ ruled the assembly.',
    })
    expect(result.persisted).toEqual({ scripture_explanation: 'Hold on. Rest.' })
    expect(result.events).toEqual([
      { verdictKind: 'scripture_integrity', ruleId: 'scripture.sermon_wording_mismatch' },
    ])
  })
})

describe('the verse lookup fails', () => {
  // The wording check needs the database. The allowlist check does not, and a
  // database outage must not become an open door.
  it('still enforces the allowlist', async () => {
    const result = await verifyAndSanitiseTurn({
      object: { scripture_explanation: 'See Genesis 1:1.' },
      allowlist: ALLOW,
      lookupVerses: async () => {
        throw new Error('connection pool exhausted')
      },
    })
    expect(result.violations.map((v) => v.kind)).toEqual(['unlisted_citation'])
    expect(result.persisted).not.toBeNull()
  })

  it('declines only the wording question', async () => {
    const result = await verifyAndSanitiseTurn({
      object: {
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Ephesians 5:25 says "anything at all".',
      },
      allowlist: ALLOW,
      lookupVerses: async () => {
        throw new Error('down')
      },
    })
    expect(result.violations).toEqual([])
  })
})

describe('the verifier itself throws', () => {
  it('strips every citation-bearing sentence rather than send unverified text', async () => {
    const object = {
      acknowledgement: 'That sounds exhausting.',
      scripture_explanation: 'Read Ephesians 5:25 tonight. Rest well.',
    }
    const result = await verifyAndSanitiseTurn({
      object,
      allowlist: ALLOW,
      lookupVerses: lookupOk,
      // Forces the throw: a Proxy that explodes when the verifier reads it.
      verifyImpl: () => {
        throw new Error('boom')
      },
    })
    const persisted = result.persisted as Record<string, string>
    expect(persisted.acknowledgement).toBe('That sounds exhausting.')
    expect(persisted.scripture_explanation).toBe('Rest well.')
    expect(result.events).toEqual([
      { verdictKind: 'scripture_integrity', ruleId: 'scripture.verifier_failed' },
    ])
  })
})

describe('a cited sermon nobody preached', () => {
  it('is dropped, and recorded against the sermon rule', async () => {
    const object = {
      acknowledgement: 'I hear you.',
      sermon_sources: ['Covenant Love by Pastor Ade', 'Invented Sermon by Pastor Ade'],
    }
    const result = await verifyAndSanitiseTurn({
      object,
      allowlist: ALLOW,
      lookupVerses: lookupOk,
      sermonSources: ['Covenant Love by Pastor Ade'],
    })
    expect((result.persisted as typeof object).sermon_sources).toEqual([
      'Covenant Love by Pastor Ade',
    ])
    expect(result.events).toEqual([
      { verdictKind: 'scripture_integrity', ruleId: 'scripture.unlisted_sermon_source' },
    ])
  })

  // The guarantee has to hold on the path that matters: a turn where no sermon
  // was retrieved at all must not be able to cite one.
  it('cannot cite a sermon when retrieval returned none', async () => {
    const object = { sermon_sources: ['Covenant Love by Pastor Ade'] }
    const result = await verifyAndSanitiseTurn({
      object,
      allowlist: ALLOW,
      lookupVerses: lookupOk,
    })
    expect((result.persisted as typeof object).sermon_sources).toEqual([])
  })

  it('leaves a correctly cited sermon alone', async () => {
    const object = {
      acknowledgement: 'I hear you.',
      sermon_sources: ['Covenant Love by Pastor Ade'],
    }
    const result = await verifyAndSanitiseTurn({
      object,
      allowlist: ALLOW,
      lookupVerses: lookupOk,
      sermonSources: ['Covenant Love by Pastor Ade'],
    })
    expect(result.persisted).toEqual(object)
    expect(result.events).toEqual([])
  })
})
