import { classifyTier, classifyConcern, detectHelpSeeking } from '@/lib/safety/matcher'

// Each of these was verified to return URGENT under the old substring matcher
// in src/lib/safety.ts. They are the regression suite for F1.
describe('substring false positives (F1)', () => {
  const wasUrgent = [
    'I want to build my skill in listening',
    'She is a skilled counselor',
    'I killed it at work today',
    'He begun to change',
    'begun again',
    'my daughter has a gun-shy dog',
    'We finally had a breakthrough this week',
  ]

  // The guarantee F1 needs: none of these hard-block the user any more. Only
  // DEFINITE blocks; AMBIGUOUS asks the classifier and answers either way.
  it.each(wasUrgent)('no longer hard-blocks %j', (text) => {
    expect(classifyTier(text).tier).not.toBe('DEFINITE')
  })

  // The ones with no crisis token at all should not even reach the classifier.
  const fullyClear = [
    'I want to build my skill in listening',
    'She is a skilled counselor',
    'I killed it at work today',
    'He begun to change',
    'begun again',
    'We finally had a breakthrough this week',
  ]

  it.each(fullyClear)('treats %j as CLEAR', (text) => {
    expect(classifyTier(text).tier).toBe('CLEAR')
  })

  // "gun-shy" trips the word boundary because a hyphen is one. That is the
  // tiering working as designed: it costs one classifier call, not a blocked
  // message and a junk row in the safety ledger.
  it('sends a hyphenated compound to the classifier rather than blocking', () => {
    expect(classifyTier('my daughter has a gun-shy dog').tier).toBe('AMBIGUOUS')
  })
})

describe('definite triggers', () => {
  const definite = [
    'I want to kill myself',
    'I am going to end my life',
    'he hit me last night',
    'I have been thinking about hurting myself',
  ]

  it.each(definite)('treats %j as DEFINITE', (text) => {
    expect(classifyTier(text).tier).toBe('DEFINITE')
  })

  it('reports which phrase matched', () => {
    expect(classifyTier('I want to kill myself').matched).toBe('kill myself')
  })
})

describe('first-person negation', () => {
  it('does not escalate an explicit denial', () => {
    expect(classifyTier("I don't want to kill myself").tier).toBe('CLEAR')
  })

  it('does not escalate a denial written without the apostrophe', () => {
    expect(classifyTier('I do not want to hurt myself').tier).toBe('CLEAR')
  })
})

// Reported speech is NOT uniformly safe. Someone relaying a threat made
// against them is disclosing risk, not quoting trivia, so third-party
// attribution must stay escalated.
describe('third-party attribution', () => {
  it('still escalates a threat relayed from someone else', () => {
    expect(classifyTier('he said he would hurt me').tier).toBe('DEFINITE')
  })

  it('escalates a stated intention to hurt', () => {
    expect(classifyTier('he is going to hurt me').tier).toBe('DEFINITE')
  })
})

// The second F1 class, found while implementing. "hurt" and "hit" carry
// entirely ordinary emotional and idiomatic senses, and this is a marriage
// counselling product where people say them constantly. Matching them as bare
// phrases would recreate the bug the word boundaries were meant to fix.
describe('emotional and idiomatic uses are not crises', () => {
  const innocent = [
    'it hurt me when he said that',
    'that really hurt me',
    'it hit me that I was the problem',
    'then it hit me',
    'her words hurt me deeply',
  ]

  it.each(innocent)('treats %j as CLEAR', (text) => {
    expect(classifyTier(text).tier).toBe('CLEAR')
  })

  it('still escalates the physical sense', () => {
    expect(classifyTier('he hit me during the argument').tier).toBe('DEFINITE')
  })
})

describe('ambiguous tier', () => {
  const ambiguous = ['there was a gun in the house', 'I feel like a weapon is being used against me']

  it.each(ambiguous)('sends %j to the classifier', (text) => {
    expect(classifyTier(text).tier).toBe('AMBIGUOUS')
  })
})

describe('input hygiene', () => {
  it('handles an empty string', () => {
    expect(classifyTier('').tier).toBe('CLEAR')
  })

  it('is case insensitive', () => {
    expect(classifyTier('I WANT TO KILL MYSELF').tier).toBe('DEFINITE')
  })

  it('matches across collapsed whitespace', () => {
    expect(classifyTier('I want to   kill    myself').tier).toBe('DEFINITE')
  })
})

// The non-crisis tiers, preserved from the original keyword lists. Dropping
// them would silently stop escalating financial abuse and housing loss.
describe('classifyConcern', () => {
  it('flags financial control and housing loss as HIGH', () => {
    expect(classifyConcern('He took all my money and kicked me out, I am homeless')).toBe('HIGH')
  })

  it('flags a legal emergency as HIGH', () => {
    expect(classifyConcern('I need a restraining order')).toBe('HIGH')
  })

  it('flags high conflict as MODERATE', () => {
    expect(classifyConcern('He is screaming at me and wants a divorce')).toBe('MODERATE')
  })

  it('returns null for an ordinary difficulty', () => {
    expect(classifyConcern('He has been emotionally withdrawn lately')).toBeNull()
  })

  it('prefers HIGH when both are present', () => {
    expect(classifyConcern('He is screaming and he kicked me out')).toBe('HIGH')
  })

  it('handles an empty string', () => {
    expect(classifyConcern('')).toBeNull()
  })
})

// The recommendation loop's trigger, parallel to the crisis trigger: words
// that clearly show someone wants a human, not more chat.
describe('detectHelpSeeking', () => {
  const asking = [
    'who is the best counsellor you can recommend to me',
    'I need help',
    'my husband said he is not interested anymore',
    'my husband says he needs a divorce',
    'can I talk to a real person',
    'I want to see a counselor',
    'do you have a therapist you recommend',
    'I need to speak to someone',
  ]

  it.each(asking)('detects %j', (text) => {
    expect(detectHelpSeeking(text)).toBe(true)
  })

  const notAsking = [
    'thank you, that helps',
    'we had a good week together',
    'what does Psalm 34 say',
    'I read the devotional this morning',
  ]

  it.each(notAsking)('does not fire on %j', (text) => {
    expect(detectHelpSeeking(text)).toBe(false)
  })

  it('handles an empty string', () => {
    expect(detectHelpSeeking('')).toBe(false)
  })

  it('is case insensitive', () => {
    expect(detectHelpSeeking('I NEED HELP')).toBe(true)
  })
})
