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
