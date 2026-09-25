import {
  analyzePunctuationDistress,
  analyzeSentenceVelocity,
  analyzeSentimentDecay,
  analyzePredictiveEscalation,
} from '@/lib/safety/predictive-escalation'

describe('Predictive Escalation Engine', () => {
  describe('analyzePunctuationDistress', () => {
    it('returns zero scores for calm input', () => {
      const res = analyzePunctuationDistress('We talked about dinner tonight.')
      expect(res.score).toBe(0)
      expect(res.distressMarkersCount).toBe(0)
      expect(res.detectedPatterns).toHaveLength(0)
    })

    it('detects frantic exclamation and question clusters', () => {
      const res = analyzePunctuationDistress('Why does he keep doing this??!! What am I supposed to do???')
      expect(res.score).toBeGreaterThanOrEqual(40)
      expect(res.detectedPatterns.some((p) => p.includes('bursts') || p.includes('clusters'))).toBe(true)
    })

    it('detects multiple sentence fragmentation ellipses', () => {
      const res = analyzePunctuationDistress('I just... he looked at me and said nothing... I cant...')
      expect(res.score).toBeGreaterThanOrEqual(12)
      expect(res.detectedPatterns.some((p) => p.includes('ellipses'))).toBe(true)
    })

    it('detects frantic ALL-CAPS distress words', () => {
      const res = analyzePunctuationDistress('HE LEFT AND NEVER CAME BACK. I AM SO HURT.')
      expect(res.score).toBeGreaterThanOrEqual(25)
      expect(res.detectedPatterns.some((p) => p.includes('capitalization'))).toBe(true)
    })
  })

  describe('analyzeSentenceVelocity', () => {
    it('handles empty conversational history gracefully', () => {
      const res = analyzeSentenceVelocity([])
      expect(res.score).toBe(0)
      expect(res.isAccelerating).toBe(false)
    })

    it('detects accelerating high-volume burst turns', () => {
      const turns = [
        { role: 'user' as const, content: 'Hi, we had a small disagreement.' },
        { role: 'user' as const, content: 'He walked out of the room.' },
        {
          role: 'user' as const,
          content:
            'Now he is shouting and threatening everything, throwing his clothes into suitcases and screaming at the top of his lungs that he never loved me and wants out of this house right now, I do not even know who this person is anymore!',
        },
      ]
      const res = analyzeSentenceVelocity(turns)
      expect(res.score).toBeGreaterThanOrEqual(30)
      expect(res.isAccelerating).toBe(true)
    })

    it('calculates velocity when timestamps are present', () => {
      const now = Date.now()
      const turns = [
        { role: 'user' as const, content: 'Message one', createdAt: new Date(now - 30000) },
        { role: 'user' as const, content: 'Message two', createdAt: new Date(now - 20000) },
        { role: 'user' as const, content: 'Message three', createdAt: new Date(now - 10000) },
        { role: 'user' as const, content: 'Message four', createdAt: new Date(now) },
      ]
      const res = analyzeSentenceVelocity(turns)
      expect(res.score).toBeGreaterThan(0)
    })
  })

  describe('analyzeSentimentDecay', () => {
    it('returns stable trajectory for non-crisis communication', () => {
      const turns = [
        { role: 'user' as const, content: 'We had a good conversation yesterday.' },
        { role: 'user' as const, content: 'Praying for patience and grace.' },
      ]
      const res = analyzeSentimentDecay(turns)
      expect(res.score).toBe(0)
      expect(res.trajectory).toBe('STABLE')
      expect(res.detectedThemes).toHaveLength(0)
    })

    it('detects acute divorce themes and calculates downward decay trajectory', () => {
      const turns = [
        { role: 'user' as const, content: 'Things have been a bit cold.' },
        { role: 'user' as const, content: 'He told me he packed his bags and wants a separation.' },
        {
          role: 'user' as const,
          content: 'He hired a divorce lawyer today and is fighting for full custody. I am done with him.',
        },
      ]
      const res = analyzeSentimentDecay(turns)
      expect(res.score).toBeGreaterThanOrEqual(60)
      expect(res.trajectory).toBe('CRITICAL')
      expect(res.detectedThemes).toContain('Divorce ideation')
      expect(res.detectedThemes).toContain('Marital separation')
    })
  })

  describe('analyzePredictiveEscalation', () => {
    it('returns low risk and no counselor recommendation for normal turns', () => {
      const messages = [
        { role: 'user' as const, content: 'How do I pray for my husband during a tough work week?' },
      ]
      const res = analyzePredictiveEscalation(messages)
      expect(res.flagged).toBe(false)
      expect(res.riskTier).toBe('LOW')
      expect(res.proactiveAction.recommendCounselors).toBe(false)
    })

    it('flags marriage heading for divorce and triggers proactive marketplace recommendation', () => {
      const messages = [
        { role: 'user' as const, content: 'We keep arguing every night.' },
        {
          role: 'assistant' as const,
          content: 'I understand this is wearying. Focus on gentle answers.',
        },
        {
          role: 'user' as const,
          content:
            'It is completely over!! He told me he filed for divorce with his attorney yesterday and wants custody, I AM PACKING MY BAGS RIGHT NOW AND CANT DO THIS ANYMORE??? What do I do?!',
        },
      ]
      const res = analyzePredictiveEscalation(messages)
      expect(res.flagged).toBe(true)
      expect(res.riskTier).toBe('CRITICAL')
      expect(res.proactiveAction.recommendCounselors).toBe(true)
      expect(res.proactiveAction.escalationCategory).toBe('PREDICTIVE_DIVORCE_RISK')
      expect(res.proactiveAction.invitationMessage).toBeTruthy()
    })
  })
})

/**
 * The merge that puts an escalation onto a generated turn.
 *
 * It used to run in the chat route AFTER verifyAndSanitiseTurn and before the
 * response was persisted and sent, so the object a member in crisis received
 * was not the object the scripture gate had checked. The text it injects is a
 * fixed constant with no citation in it, so nothing was ever fabricated -- the
 * defect is structural: a text mutation behind the gate is one edit away from
 * carrying a verse nothing verified, and the whole premise of that gate is
 * catching an invented verse before a woman in crisis reads it as Scripture.
 *
 * So the merge is a pure function called BEFORE the gate, and the last test
 * here is the one that matters: a citation arriving through the merge is caught
 * by the same verifier as one the model wrote.
 */
describe('folding an escalation into a turn', () => {
  const { withPredictiveEscalation } = require('@/lib/safety/predictive-escalation')
  const { verifyAndSanitiseTurn } = require('@/lib/scripture/turn')

  function flagged(overrides: Record<string, unknown> = {}) {
    return {
      score: 80,
      flagged: true,
      riskTier: 'CRITICAL' as const,
      signals: {} as never,
      proactiveAction: {
        recommendCounselors: true,
        escalationCategory: 'HIGH_VOLATILITY' as const,
        invitationMessage: 'Our counselors are available for confidential sessions.',
        ...overrides,
      },
    }
  }

  const calm = {
    score: 4,
    flagged: false,
    riskTier: 'LOW' as const,
    signals: {} as never,
    proactiveAction: {
      recommendCounselors: false,
      escalationCategory: null,
      invitationMessage: null,
    },
  }

  const turn = () => ({
    acknowledgement: 'I am here with you.',
    human_escalation: { required: false, category: null, reason: null },
  })

  it('raises the escalation and the counsellor offer on a flagged turn', () => {
    const merged = withPredictiveEscalation(turn(), flagged()) as Record<string, any>

    expect(merged.recommend_counselors).toBe(true)
    expect(merged.human_escalation.required).toBe(true)
    expect(merged.human_escalation.category).toBe('HIGH_VOLATILITY')
    expect(merged.human_escalation.reason).toMatch(/confidential sessions/)
  })

  // The model's wording is about this conversation; ours is the same sentence
  // on every flagged turn.
  it('leaves wording the model supplied alone', () => {
    const own = {
      acknowledgement: 'I am here.',
      human_escalation: { required: false, category: 'ABUSE', reason: 'She asked for a pastor.' },
    }

    const merged = withPredictiveEscalation(own, flagged()) as Record<string, any>

    expect(merged.human_escalation.category).toBe('ABUSE')
    expect(merged.human_escalation.reason).toBe('She asked for a pastor.')
    expect(merged.human_escalation.required).toBe(true)
  })

  it('changes nothing on a turn that was not flagged', () => {
    const original = turn()

    expect(withPredictiveEscalation(original, calm)).toBe(original)
  })

  /**
   * Pure, because the route now hands the result to the verifier rather than
   * editing the verified object in place. A merge that mutated its argument
   * would leave the gate reading a different object from the one it returned.
   */
  it('returns a new object and does not touch the one it was given', () => {
    const original = turn()
    const merged = withPredictiveEscalation(original, flagged())

    expect(merged).not.toBe(original)
    expect(original.human_escalation.required).toBe(false)
    expect((original as Record<string, unknown>).recommend_counselors).toBeUndefined()
  })

  // Nothing to escalate on, and verifyAndSanitiseTurn answers null for it --
  // which is what sends the scripted fallback.
  it('passes a missing turn straight through', () => {
    expect(withPredictiveEscalation(undefined, flagged())).toBeUndefined()
    expect(withPredictiveEscalation(null, flagged())).toBeNull()
  })

  /**
   * The point of the ordering, composed the way the route composes it.
   *
   * An escalation reason carrying a citation nothing retrieved is cut by the
   * same verifier that cuts one the model wrote. Merged after the gate -- where
   * this lived -- it would have been persisted and sent unread.
   */
  it('puts injected text through the scripture gate', async () => {
    const merged = withPredictiveEscalation(
      turn(),
      flagged({ invitationMessage: 'Hold on to Hezekiah 3:16 tonight. Our counselors are here.' })
    )

    const outcome = await verifyAndSanitiseTurn({
      object: merged,
      allowlist: [],
      lookupVerses: async () => new Map(),
    })

    const persisted = outcome.persisted as Record<string, any>
    expect(persisted.human_escalation.reason).not.toMatch(/Hezekiah/)
    expect(persisted.human_escalation.reason).toMatch(/Our counselors are here/)
    // Still an escalation: the member is offered a person either way.
    expect(persisted.human_escalation.required).toBe(true)
    expect(persisted.recommend_counselors).toBe(true)
  })
})
