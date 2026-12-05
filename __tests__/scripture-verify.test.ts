import { verifyResponse, sanitiseResponse } from '@/lib/scripture/verify'

const EPH =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'
const verses = new Map([['Ephesians 5:25', EPH]])
const ALLOW = ['Ephesians 5:25']

const judge = (response: Record<string, unknown>, extra: Partial<{ sermonText: string }> = {}) =>
  verifyResponse({ response, allowlist: ALLOW, verses, ...extra })

describe('every rendered field is scanned', () => {
  // Each of these returned ok:true before, because the field was not on a
  // hand-maintained list while the client rendered it anyway.
  it.each([
    ['next_steps', { next_steps: ['Read Genesis 3:16 together tonight.'] }],
    ['acknowledgement', { acknowledgement: 'Malachi 2:16 says "I hate divorce," so stay.' }],
    ['immediate_grounding_action', { immediate_grounding_action: 'Breathe and recall Isaiah 41:10.' }],
    ['avoid_actions', { avoid_actions: ['Do not quote Proverbs 21:9 at him.'] }],
    ['human_escalation.reason', { human_escalation: { required: true, category: null, reason: 'See James 1:19.' } }],
    ['follow_up_questions', { follow_up_questions: ['Have you read Hosea 3:1?'] }],
  ])('catches an unlisted citation in %s', (_label, response) => {
    const result = judge(response as Record<string, unknown>)
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unlisted_citation')
  })

  // The user's own words come back in this field. Scanning them would flag the
  // user for what they said.
  it('never scans extracted_facts sourceMessage', () => {
    const result = judge({
      extracted_facts: {
        primary_marriage_problem: {
          value: 'distance',
          confidenceScore: 80,
          sourceMessage: 'He keeps quoting Genesis 3:16 at me.',
        },
      },
    })
    expect(result.ok).toBe(true)
  })
})

describe('citations', () => {
  it('passes an allowlisted citation', () => {
    expect(judge({ scripture_references: ['Ephesians 5:25'] }).ok).toBe(true)
  })

  it('flags citation-shaped text naming no real book', () => {
    const result = judge({ scripture_explanation: 'As Genesys 1:1 reminds us, beginnings matter.' })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unresolved_citation')
  })

  it('flags a compact-ordinal citation used to evade', () => {
    const result = judge({ personalised_prayer: 'Father, as 1Co 13:4 teaches, make me patient.' })
    expect(result.ok).toBe(false)
    expect(result.violations[0].citation).toBe('1 Corinthians 13:4')
  })
})

describe('quotes are judged against the citation in their own sentence', () => {
  it('passes a faithful quote', () => {
    expect(
      judge({
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Paul writes "Husbands, love your wives".',
      }).ok
    ).toBe(true)
  })

  it('flags invented wording attributed to a real verse', () => {
    const result = judge({
      scripture_references: ['Ephesians 5:25'],
      scripture_explanation: 'Ephesians 5:25 says "you must obey every strict financial command".',
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('wording_mismatch')
  })

  it('flags single-quoted invented wording', () => {
    const result = judge({
      scripture_explanation:
        "Ephesians 5:25 says 'wives must obey every strict financial command of their husbands'.",
    })
    expect(result.ok).toBe(false)
  })

  // One faithful quote used to excuse every invented one beside it.
  it('judges each quote on its own', () => {
    const result = judge({
      scripture_explanation:
        'Ephesians 5:25 says "Husbands, love your wives" and "a wife must hand every financial decision to her husband".',
    })
    expect(result.ok).toBe(false)
  })

  // A quoted sermon title beside a citation reads as the verse's wording, and
  // position is all a reader has to go on. It once passed whenever the title
  // appeared in this turn's sermon text; that same exemption let a misquoted
  // verse through because it was in the sermon. The grounding now tells the
  // model to keep a title or the pastor's words out of a cited sentence.
  it('judges a quoted sermon title beside a citation, even when the sermon carries it', () => {
    const result = judge(
      {
        scripture_explanation:
          'In "When Love Keeps Its Promises", your pastor tied this to Ephesians 5:25.',
      },
      { sermonText: 'From "When Love Keeps Its Promises" by Pastor Dale: love is a decision.' }
    )
    expect(result.ok).toBe(false)
    expect(result.violations[0]).toMatchObject({ kind: 'wording_mismatch', echoesSermon: true })
  })

  it('keeps a sermon title in a sentence of its own', () => {
    expect(
      judge(
        {
          scripture_explanation:
            'Your pastor preached "When Love Keeps Its Promises". He tied it to Ephesians 5:25.',
        },
        { sermonText: 'From "When Love Keeps Its Promises" by Pastor Dale: love is a decision.' }
      ).ok
    ).toBe(true)
  })

  // Without that grounding we cannot tell a title from a fabrication, so we
  // over-strip. That is the safe direction: removing an unverifiable claim
  // costs a sentence, letting one through costs the reader's trust.
  it('flags an unattributable quote beside a citation', () => {
    expect(
      judge({
        scripture_explanation:
          'In "When Love Keeps Its Promises", your pastor tied this to Ephesians 5:25.',
      }).ok
    ).toBe(false)
  })

  // The bypass: reversing the order must not defeat the check.
  it.each([
    ['"you must obey every strict financial command", says Ephesians 5:25.', false],
    ['Ephesians 5:25 says "you must obey every strict financial command".', false],
    ['"Husbands, love your wives", says Ephesians 5:25.', true],
    ['Ephesians 5:25 says "Husbands, love your wives".', true],
  ])('judges %j the same either way', (text, expected) => {
    expect(judge({ scripture_references: ['Ephesians 5:25'], scripture_explanation: text }).ok).toBe(
      expected
    )
  })

  it('ignores a suggested script in its own sentence', () => {
    expect(
      judge({
        practical_assignment:
          'Pray over Ephesians 5:25. Then tell him "I miss talking with you in the evenings".',
      }).ok
    ).toBe(true)
  })

  it("keeps the pastor's own words when no citation shares their sentence", () => {
    expect(
      judge(
        {
          scripture_explanation:
            'Read Ephesians 5:25 tonight. As your pastor said, "love is a decision you make each morning".',
        },
        { sermonText: 'love is a decision you make each morning' }
      ).ok
    ).toBe(true)
  })
})

describe('degradation', () => {
  it('still enforces the allowlist with no verse text available', () => {
    const result = verifyResponse({
      response: { scripture_explanation: 'See Colossians 3:13.' },
      allowlist: ALLOW,
      verses: new Map(),
    })
    expect(result.ok).toBe(false)
  })

  it('declines to judge wording it cannot look up', () => {
    const result = verifyResponse({
      response: { scripture_explanation: 'Ephesians 5:25 says "anything at all".' },
      allowlist: ALLOW,
      verses: new Map(),
    })
    expect(result.ok).toBe(true)
  })
})

describe('sanitiseResponse', () => {
  it('removes the offending sentence and keeps the rest', () => {
    const response = {
      acknowledgement: 'That sounds exhausting, and you are not failing.',
      scripture_explanation: 'Paul is gentle here. As Genesys 1:1 reminds us, beginnings matter. Rest tonight.',
      scripture_references: [],
    }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string>
    expect(cleaned.acknowledgement).toBe('That sounds exhausting, and you are not failing.')
    expect(cleaned.scripture_explanation).toBe('Paul is gentle here. Rest tonight.')
  })

  // The old sanitiser deleted only the canonical string, so this survived.
  it('removes a non-canonical citation and its invented quote', () => {
    const response = {
      personalised_prayer: 'Father, as 1Co 13:4 says "a wife must never question her husband", help me.',
    }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string>
    expect(cleaned.personalised_prayer).not.toContain('1Co 13:4')
    expect(cleaned.personalised_prayer).not.toContain('never question her husband')
  })

  it('drops an array item that carries a violation, keeping its siblings', () => {
    const response = { next_steps: ['Take a walk together.', 'Read Genesis 3:16 tonight.'] }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string[]>
    expect(cleaned.next_steps).toEqual(['Take a walk together.'])
  })

  it('filters scripture_references to the allowlist', () => {
    const response = { scripture_references: ['Ephesians 5:25', 'Genesis 1:1'] }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string[]>
    expect(cleaned.scripture_references).toEqual(['Ephesians 5:25'])
  })

  it('returns the response untouched when nothing was found', () => {
    const response = { acknowledgement: 'I hear you.' }
    expect(sanitiseResponse(response, [], ALLOW)).toEqual(response)
  })
})

describe('sanitising leaves no orphaned punctuation', () => {
  // A sentence terminator sits INSIDE its closing quote mark, so cutting to
  // the terminator stranded the quote: a flagged field sanitised down to a
  // single lone double-quote character.
  it('takes the closing quote with the sentence', () => {
    const response = { biblical_principle: 'He said "Genesys 1:1 is the start."' }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string>
    expect(cleaned.biblical_principle).not.toContain('Genesys')
    expect(cleaned.biblical_principle.trim()).not.toBe('"')
  })
})

describe('being in the sermon shields nothing', () => {
  // THE regression. A transcript misquotes Ephesians 5:25 without quotation
  // marks, the model quotes the pastor's wording beside the citation, and the
  // old attribution exemption waved it through because it was found verbatim
  // in this turn's sermon text. Restoring that exemption turns this red.
  const MISQUOTING_SERMON =
    'Brothers, hear me. Paul said husbands rule over your wives even as Christ ruled the assembly, and he meant it.'

  it('judges a misquoted verse the model repeated from the sermon', () => {
    const result = judge(
      {
        scripture_explanation:
          'Ephesians 5:25 says "husbands rule over your wives even as Christ ruled the assembly".',
      },
      { sermonText: MISQUOTING_SERMON }
    )
    expect(result.ok).toBe(false)
    expect(result.violations).toEqual([
      expect.objectContaining({ kind: 'wording_mismatch', citation: 'Ephesians 5:25', echoesSermon: true }),
    ])
  })

  it('cuts it from what the member is shown', () => {
    const response = {
      scripture_explanation:
        'You are not alone. Ephesians 5:25 says "husbands rule over your wives even as Christ ruled the assembly". Rest tonight.',
    }
    const { violations } = judge(response, { sermonText: MISQUOTING_SERMON })
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string>
    expect(cleaned.scripture_explanation).toBe('You are not alone. Rest tonight.')
  })

  it("judges the pastor's commentary once a citation shares its sentence", () => {
    const result = judge(
      {
        scripture_explanation:
          'Ephesians 5:25 and, as your pastor said, "love is a decision you make each morning".',
      },
      { sermonText: 'love is a decision you make each morning' }
    )
    expect(result.ok).toBe(false)
    expect(result.violations[0].echoesSermon).toBe(true)
  })

  it('still passes a faithful quotation the sermon also carries', () => {
    expect(
      judge(
        { scripture_explanation: 'Ephesians 5:25 says "Husbands, love your wives".' },
        { sermonText: 'Paul wrote, Husbands, love your wives. That is our text.' }
      ).ok
    ).toBe(true)
  })

  it("labels a fabrication the sermon never carried as the model's own", () => {
    const result = judge(
      { scripture_explanation: 'Ephesians 5:25 says "love your husband".' },
      { sermonText: 'Pastor Dale spoke about how we honour one another.' }
    )
    expect(result.ok).toBe(false)
    expect(result.violations[0].echoesSermon).toBeUndefined()
  })
})

/**
 * A sermon source gets the scripture treatment.
 *
 * The schema enum stops a fabricated sermon being generated; this is the
 * second line, for the same reason the corpus check sits behind the citation
 * enum. "Never attribute teachings to preachers who never made them" was a
 * prompt instruction only, and a prompt instruction is not a guarantee.
 */
describe('sermon sources', () => {
  const RETRIEVED = ['Covenant Love by Pastor Ade', 'Hope in Romans 8:28 by Pastor Ade']

  const judgeSermons = (response: Record<string, unknown>, sermonSources = RETRIEVED) =>
    verifyResponse({ response, allowlist: ALLOW, verses, sermonSources })

  it('passes a sermon this turn actually retrieved', () => {
    expect(judgeSermons({ sermon_sources: ['Covenant Love by Pastor Ade'] }).ok).toBe(true)
  })

  it('flags a sermon this turn did not retrieve', () => {
    const result = judgeSermons({ sermon_sources: ['A Sermon Nobody Preached by Pastor Ade'] })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unlisted_sermon_source')
    expect(result.violations[0].field).toBe('sermon_sources.0')
  })

  // A real preacher's name attached to a sermon they never gave is the exact
  // misattribution the requirement names, and it is the likeliest shape of it.
  it('flags a real preacher cited for a sermon that was not retrieved', () => {
    expect(judgeSermons({ sermon_sources: ['Covenant Love by Pastor Someone Else'] }).ok).toBe(false)
  })

  // Fails closed, like the citation allowlist: no retrieval means nothing
  // citable, not everything citable.
  it('flags every source when no sermon was retrieved', () => {
    const result = verifyResponse({
      response: { sermon_sources: ['Covenant Love by Pastor Ade'] },
      allowlist: ALLOW,
      verses,
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unlisted_sermon_source')
  })

  it('passes an empty list', () => {
    expect(judgeSermons({ sermon_sources: [] }).ok).toBe(true)
  })

  // A sermon title is not a claim about what a verse says. It came from the
  // church's own corpus, already screened, and the exact match against
  // retrieval vouches for it far more strongly than a citation scan could --
  // which would otherwise drop a legitimately titled sermon.
  it('does not judge a retrieved sermon title as a citation', () => {
    expect(judgeSermons({ sermon_sources: ['Hope in Romans 8:28 by Pastor Ade'] }).ok).toBe(true)
  })

  it('keeps the sound source and drops only the invented one', () => {
    const response = {
      sermon_sources: ['Covenant Love by Pastor Ade', 'Invented Sermon by Pastor Ade'],
      next_steps: ['Pray together tonight.'],
    }
    const result = judgeSermons(response)
    const clean = sanitiseResponse(response, result.violations, ALLOW) as typeof response
    expect(clean.sermon_sources).toEqual(['Covenant Love by Pastor Ade'])
    expect(clean.next_steps).toEqual(['Pray together tonight.'])
  })

  // The guidance is what the member came for; an invented source is not a
  // reason to throw the answer away.
  it('leaves the rest of the turn standing', () => {
    const response = {
      sermon_sources: ['Invented Sermon by Pastor Ade'],
      biblical_principle: 'Love is patient.',
      scripture_references: ['Ephesians 5:25'],
    }
    const result = judgeSermons(response)
    const clean = sanitiseResponse(response, result.violations, ALLOW) as typeof response
    expect(clean.sermon_sources).toEqual([])
    expect(clean.biblical_principle).toBe('Love is patient.')
    expect(clean.scripture_references).toEqual(['Ephesians 5:25'])
  })
})

// The two new prose sections are rendered to the member, so they are scanned
// like every other rendered field.
describe('the new guidance sections are scanned', () => {
  it.each([
    ['pastoral_considerations', { pastoral_considerations: ['Weigh what Genesis 3:16 implies here.'] }],
    ['further_study', { further_study: ['Sit with Malachi 2:16 this week.'] }],
  ])('catches an unlisted citation in %s', (_label, response) => {
    const result = judge(response as Record<string, unknown>)
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unlisted_citation')
  })
})
