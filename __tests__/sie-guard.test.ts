/**
 * The gate a model's own scripture has to pass through.
 *
 * The product rule is that a model may know the Bible and may not use what
 * it knows until SIE has answered. These tests are that rule: an invented
 * verse, a misremembered wording and an unreadable corpus must all end with
 * nothing reaching the member.
 */
import { adjudicateFromMemory, isPermitted, guardTurn } from '@/lib/sie/guard'
import type { Citation } from '@/lib/scripture/citations'

const EPH_4_26 =
  '“Be angry, and don’t sin.” Don’t let the sun go down on your wrath,'
const JAM_1_19 =
  'So, then, my beloved brothers, let every man be swift to hear, slow to speak, and slow to anger;'

/** Only the two verses above exist in this corpus. */
const corpus = async (citations: Citation[]) => {
  const known = new Map([
    ['Ephesians 4:26', EPH_4_26],
    ['James 1:19', JAM_1_19],
  ])
  const out = new Map<string, string>()
  for (const c of citations) {
    const key = `${c.book} ${c.chapter}:${c.verse}`
    const text = known.get(key)
    if (text !== undefined) out.set(key, text)
  }
  return out
}

describe('adjudicating a verse the model produced from memory', () => {
  it('permits a curated verse quoted exactly', async () => {
    const result = await adjudicateFromMemory({
      reference: 'Ephesians 4:26',
      quotedText: EPH_4_26,
      lookupVerses: corpus,
    })
    expect(result.verdict).toBe('allow')
    expect(isPermitted(result.verdict)).toBe(true)
    expect(result.corpusText).toBe(EPH_4_26)
    expect(result.record?.id).toBe('eph-4-26')
  })

  it('attaches the contraindications with the permission', async () => {
    // Permission without limits is how a verse gets misused. The engine
    // must hand both over together or neither.
    const result = await adjudicateFromMemory({
      reference: 'Eph 4:26',
      lookupVerses: corpus,
    })
    expect(result.verdict).toBe('allow')
    expect(result.contraindications.length).toBeGreaterThan(0)
    expect(result.insteadSay).toBeTruthy()
    expect(result.requiresSafetyResources).toBe(true)
  })

  it('refuses a verse that is not in the corpus', async () => {
    // The commonest hallucination shape: a real-sounding reference whose
    // verse does not exist.
    const result = await adjudicateFromMemory({
      reference: 'Ephesians 4:99',
      quotedText: 'Be ye kind one to another in all the seasons of marriage.',
      lookupVerses: corpus,
    })
    expect(result.verdict).toBe('not_in_corpus')
    expect(isPermitted(result.verdict)).toBe(false)
    expect(result.corpusText).toBeNull()
  })

  it('refuses a real verse quoted in words that are not its own', async () => {
    const result = await adjudicateFromMemory({
      reference: 'Ephesians 4:26',
      quotedText: 'Be angry but do not let the sun set on your anger, for God hates a grudge.',
      lookupVerses: corpus,
    })
    expect(result.verdict).toBe('wording_mismatch')
    expect(isPermitted(result.verdict)).toBe(false)
    // The corpus wording is still returned, so the caller can correct the
    // quotation rather than merely drop it.
    expect(result.corpusText).toBe(EPH_4_26)
  })

  it('refuses a reference that is not a reference', async () => {
    const result = await adjudicateFromMemory({
      reference: 'the book of marriage, chapter two',
      lookupVerses: corpus,
    })
    expect(result.verdict).toBe('unparseable')
    expect(result.citation).toBeNull()
    expect(isPermitted(result.verdict)).toBe(false)
  })

  it('fails closed when the corpus cannot be consulted', async () => {
    const result = await adjudicateFromMemory({
      reference: 'Ephesians 4:26',
      quotedText: EPH_4_26,
      lookupVerses: async () => {
        throw new Error('corpus down')
      },
    })
    expect(result.verdict).toBe('unverifiable')
    expect(isPermitted(result.verdict)).toBe(false)
    expect(result.corpusText).toBeNull()
  })

  it('permits an uncurated verse as a quotation but not as a counselling basis', async () => {
    // The ordinary case for a correctly remembered verse: real, accurate,
    // and outside the few dozen passages SIE holds knowledge for.
    const result = await adjudicateFromMemory({
      reference: 'James 1:19',
      quotedText: JAM_1_19,
      lookupVerses: async () => new Map([['James 1:19', JAM_1_19]]),
    })
    // James 1:19 IS curated, so force the uncurated path with a verse that
    // exists in this stub corpus but has no record.
    expect(result.verdict).toBe('allow')

    const uncurated = await adjudicateFromMemory({
      reference: 'Genesis 1:1',
      quotedText: 'In the beginning, God created the heavens and the earth.',
      lookupVerses: async () =>
        new Map([['Genesis 1:1', 'In the beginning, God created the heavens and the earth.']]),
    })
    expect(uncurated.verdict).toBe('allow_uncurated')
    expect(isPermitted(uncurated.verdict)).toBe(true)
    expect(uncurated.record).toBeNull()
    expect(uncurated.reason).toContain('do not build a counselling application on it')
  })

  it('tolerates the spellings a model actually produces', async () => {
    for (const reference of ['Ephesians 4:26', 'eph 4:26', 'EPH. 4:26', 'Eph 4:26']) {
      const result = await adjudicateFromMemory({ reference, lookupVerses: corpus })
      expect(result.citation).toBe('Ephesians 4:26')
      expect(result.verdict).toBe('allow')
    }
    // Psalm resolves to the canonical Psalms, which is what the records use.
    const psalm = await adjudicateFromMemory({
      reference: 'Psalm 51:10',
      lookupVerses: async () => new Map([['Psalms 51:10', 'stub']]),
    })
    expect(psalm.citation).toBe('Psalms 51:10')
  })

  it('refuses a dot separator rather than guessing at it', async () => {
    // The shared parser declines "Ephesians 4.26" deliberately: a dot is
    // ambiguous with ordinary prose ("the ratio is 4.26"), and it returns
    // null rather than mis-resolving. Refusal is the safe direction, so the
    // engine must inherit it rather than work around it.
    const result = await adjudicateFromMemory({
      reference: 'Ephesians 4.26',
      lookupVerses: corpus,
    })
    expect(result.verdict).toBe('unparseable')
    expect(isPermitted(result.verdict)).toBe(false)
  })

  it('surfaces the contested reading on a contested passage', async () => {
    const result = await adjudicateFromMemory({
      reference: 'Matthew 19:8',
      lookupVerses: async () => new Map([['Matthew 19:8', 'stub text']]),
      tradition: 'Baptist',
    })
    expect(result.disagreements.map((d) => d.id)).toContain('divorce-grounds')
    // The tradition is added, and the other positions survive it.
    const divorce = result.disagreements.find((d) => d.id === 'divorce-grounds')!
    expect(divorce.positions.length).toBeGreaterThan(3)
    expect(divorce.handling.toLowerCase()).toMatch(/safe|harm/)
  })
})

describe('guarding a whole turn', () => {
  const object = {
    acknowledgement: 'I hear you.',
    biblical_principle: 'Anger is not an excuse for sin.',
    scripture_references: ['Ephesians 4:26'],
    scripture_explanation: 'Ephesians 4:26 says "Be angry, and don’t sin."',
    next_steps: [],
  }

  it('passes a turn that cites only what it was permitted', async () => {
    const result = await guardTurn({
      object,
      allowlist: ['Ephesians 4:26'],
      lookupVerses: corpus,
    })
    expect(result.persisted).not.toBeNull()
    expect(result.violations).toEqual([])
    expect(result.intervened).toBe(false)
  })

  it('intervenes on a citation the turn was not permitted', async () => {
    const result = await guardTurn({
      object: { ...object, scripture_references: ['Jeremiah 29:11'] },
      allowlist: ['Ephesians 4:26'],
      lookupVerses: corpus,
    })
    expect(result.intervened).toBe(true)
    expect(result.violations.length).toBeGreaterThan(0)
  })

  it('withholds the turn entirely when there is nothing to check', async () => {
    const result = await guardTurn({
      object: null,
      allowlist: [],
      lookupVerses: corpus,
    })
    expect(result.persisted).toBeNull()
    expect(result.intervened).toBe(true)
    expect(result.events.map((e) => e.ruleId)).toContain('schema_rejected')
  })
})
