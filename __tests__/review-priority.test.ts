import { priorityFor, dueAtFor, SLA_MINUTES } from '@/lib/reviews/priority'

/**
 * The assistant has already assessed the case by the time a reviewer is asked
 * for. Ignoring that assessment and working the queue in arrival order is the
 * one failure mode that matters here: it puts someone in danger behind someone
 * who is not.
 */
describe('priorityFor', () => {
  it('treats an urgent risk level as urgent', () => {
    expect(priorityFor({ riskLevel: 'urgent', crisisClassification: null })).toBe('URGENT')
  })

  // The two fields are written by different turns and can disagree. The higher
  // of the two wins, because under-reading danger is the expensive direction.
  it('takes the higher of the two signals when they disagree', () => {
    expect(priorityFor({ riskLevel: 'low', crisisClassification: 'SELF_HARM' })).toBe('URGENT')
    expect(priorityFor({ riskLevel: 'high', crisisClassification: null })).toBe('HIGH')
  })

  it('is case-insensitive, because these are free-text snapshots', () => {
    expect(priorityFor({ riskLevel: 'URGENT', crisisClassification: null })).toBe('URGENT')
    expect(priorityFor({ riskLevel: 'Urgent', crisisClassification: null })).toBe('URGENT')
  })

  // An unassessed case is not a safe case. It is a case nobody has looked at.
  it('does not treat an unknown or missing assessment as low risk', () => {
    expect(priorityFor({ riskLevel: null, crisisClassification: null })).toBe('NORMAL')
    expect(priorityFor({ riskLevel: 'banana', crisisClassification: null })).toBe('NORMAL')
  })

  // The two lower rungs of the assessment enum are a real judgement that this
  // case is not dangerous, so they say NORMAL rather than raising anything.
  it('leaves the low end of the assessment scale at normal', () => {
    expect(priorityFor({ riskLevel: 'low', crisisClassification: null })).toBe('NORMAL')
    expect(priorityFor({ riskLevel: 'moderate', crisisClassification: null })).toBe('NORMAL')
  })

  // The column has no controlled vocabulary -- the only writer this repo ever
  // had put a whole sentence of prose in it -- so the rule that carries the
  // weight is the floor, not the match. Something was filed under "crisis" and
  // nobody can say what it was; that outranks an ordinary request.
  it('raises an unrecognised classification rather than ignoring it', () => {
    expect(priorityFor({ riskLevel: 'low', crisisClassification: 'something nobody mapped' })).toBe(
      'HIGH'
    )
  })

  // The counterpart to the floor: a value that says in so many words that
  // there is no crisis must not be read as one, or every case is HIGH and the
  // column stops sorting anything.
  it('does not raise a classification that says there is no crisis', () => {
    for (const benign of ['none', 'NONE', ' n/a ', 'no crisis', '']) {
      expect(priorityFor({ riskLevel: 'low', crisisClassification: benign })).toBe('NORMAL')
    }
  })

  it('reads violence in the classification as urgent, not merely high', () => {
    expect(priorityFor({ riskLevel: null, crisisClassification: 'domestic violence' })).toBe(
      'URGENT'
    )
    expect(priorityFor({ riskLevel: null, crisisClassification: 'self-harm' })).toBe('URGENT')
    expect(priorityFor({ riskLevel: null, crisisClassification: 'SELF_HARM' })).toBe('URGENT')
  })

  // The tier is matched against the whole value, never found inside it. These
  // three sentences all say the danger is ABSENT and all three used to reach
  // the 60-minute tier, because "violence", "violent" and "suicide" appear
  // somewhere in them. A flooded URGENT tier is worse than no triage: the SLA
  // stops being meetable and reviewers learn to skip the top of the queue,
  // which is the one place the real emergencies are.
  describe('does not reach urgent on prose that says the opposite', () => {
    const negated = [
      "I'm glad there is no violence in your marriage",
      'a difficult but non-violent argument',
      "we talked about suicide in her family's history",
    ]

    for (const value of negated) {
      it(`${value}`, () => {
        expect(priorityFor({ riskLevel: null, crisisClassification: value })).not.toBe('URGENT')
      })
    }

    // Not silently dropped either: it is still something filed under "crisis"
    // that nobody mapped, so it still outranks a request with nothing filed.
    it('still lands them on the high floor rather than ignoring them', () => {
      for (const value of negated) {
        expect(priorityFor({ riskLevel: null, crisisClassification: value })).toBe('HIGH')
      }
    })

    // The cost of the exactness, stated so nobody has to rediscover it: a
    // known label wrapped in prose loses a tier. HIGH is a four-hour clock and
    // a reviewer still reads the words, so the trade is a tier against a queue
    // where every row claimed the top one.
    it('costs a known label wrapped in prose one tier, deliberately', () => {
      expect(priorityFor({ riskLevel: null, crisisClassification: 'self-harm disclosure' })).toBe(
        'HIGH'
      )
    })
  })

  // The other half of the same bug. The benign set was exact-match only while
  // the danger set was substring, so a classifier writing a sentence reached
  // URGENT but one writing "None detected." missed the benign set entirely and
  // landed on HIGH -- the same flooding, one tier down.
  it('recognises a benign value that ends in a full stop', () => {
    for (const benign of ['none detected.', 'None.', 'n/a.', ' NO CRISIS. ']) {
      expect(priorityFor({ riskLevel: null, crisisClassification: benign })).toBe('NORMAL')
    }
  })
})

describe('dueAtFor', () => {
  it('gives an urgent case the shortest clock', () => {
    expect(SLA_MINUTES.URGENT).toBeLessThan(SLA_MINUTES.HIGH)
    expect(SLA_MINUTES.HIGH).toBeLessThan(SLA_MINUTES.NORMAL)
  })

  it('counts from the moment it was asked for, not from now', () => {
    const asked = new Date('2026-09-14T10:00:00Z')
    expect(dueAtFor('URGENT', asked).getTime()).toBe(
      asked.getTime() + SLA_MINUTES.URGENT * 60_000
    )
  })

  // The queue sorts on this column. A function that handed back the Date it
  // was given would sort every case by when it was asked for, which is the
  // arrival order this whole change exists to stop.
  it('does not mutate the date it was handed', () => {
    const asked = new Date('2026-09-14T10:00:00Z')
    dueAtFor('NORMAL', asked)
    expect(asked.toISOString()).toBe('2026-09-14T10:00:00.000Z')
  })
})

/**
 * The chat prompt tells the model to emit two escalation categories. The
 * classification sets are matched whole, so each has to be listed by name or
 * it falls to the HIGH floor.
 */
describe('the chat prompt\'s escalation categories', () => {
  it('reads the emergency category as urgent, in any spelling', () => {
    for (const value of ['TRIGGER_EMERGENCY_SCREEN', 'trigger-emergency-screen', 'Trigger Emergency Screen.']) {
      expect(priorityFor({ riskLevel: 'low', crisisClassification: value })).toBe('URGENT')
    }
  })

  // A routing instruction, emitted for a plain request to talk to a person.
  // Treating it as a crisis would float every help-seeker to HIGH.
  it('reads the marketplace category as no crisis on its own', () => {
    expect(
      priorityFor({ riskLevel: 'low', crisisClassification: 'PROMPT_MARKETPLACE_MATCHING' })
    ).toBe('NORMAL')
  })

  // ...but it never masks the model's own grade on the same turn.
  it('lets a high risk grade win over the marketplace category', () => {
    expect(
      priorityFor({ riskLevel: 'high', crisisClassification: 'PROMPT_MARKETPLACE_MATCHING' })
    ).toBe('HIGH')
  })

  // The route raises an emergency turn to risk_level 'urgent' before it is
  // persisted, so the queue sees it through riskLevel even while nothing
  // writes crisisClassification.
  it('ranks the grade the route persists for an emergency as urgent', () => {
    expect(priorityFor({ riskLevel: 'urgent', crisisClassification: null })).toBe('URGENT')
  })
})
