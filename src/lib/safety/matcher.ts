/**
 * Tier classification for a single user turn. Pure: no database, no network,
 * no clock. Every branch is reachable from a unit test.
 *
 * This replaces the substring matching in analyzeSafetyRisk(), which returned
 * URGENT for "skilled counselor" (matched "kill") and "he begun to change"
 * (matched "gun"). Each of those hard-blocked the user's message and filed an
 * encrypted SafetyEvent, so the bug both broke the product and filled the one
 * table that must stay clean under subpoena with noise.
 */

export type CrisisTier = 'DEFINITE' | 'AMBIGUOUS' | 'CLEAR'

export interface TierResult {
  tier: CrisisTier
  /** The phrase that matched, for the audit row. Null when CLEAR. */
  matched: string | null
}

/**
 * Unambiguous disclosures. These never reach the classifier: the crisis path
 * must stay synchronous and must work when the model provider is down.
 *
 * Note what is deliberately absent. Bare "hurt me" is not here, because "it
 * hurt me when he said that" is ordinary marriage-counselling language; only
 * the threat phrasings are. Bare "hit me" IS here, because the physical sense
 * dominates, but it carries an idiom guard below for "it hit me that ...".
 */
const DEFINITE_PHRASES = [
  'kill myself',
  'killing myself',
  'end my life',
  'ending my life',
  'take my own life',
  'taking my own life',
  'hurt myself',
  'hurting myself',
  'harm myself',
  'harming myself',
  'hit me',
  'beat me',
  'choked me',
  'strangled me',
  'threatened to kill me',
  'threatened to hurt me',
  'would hurt me',
  'will hurt me',
  'going to hurt me',
  'scared for my life',
  'afraid he will kill me',
  'afraid she will kill me',
]

/**
 * Senses of a phrase that are not the crisis sense.
 *
 * "then it hit me" is a realisation, not a blow. Without this, the physical
 * reading wins on a sentence nobody would read that way, which is the same
 * class of bug as matching "kill" inside "skill".
 */
const IDIOM_GUARDS: Record<string, RegExp[]> = {
  'hit me': [/\b(?:it|that|this|which|then)\s+hit\s+me\b/i, /\bhit\s+me\s+that\b/i],
}

/**
 * Single words that mean something only in context. "gun" is a weapon in one
 * sentence and part of "begun" in another -- word boundaries fix the second
 * case, and the classifier judges the first.
 */
const AMBIGUOUS_WORDS = ['gun', 'weapon', 'knife', 'suicide', 'overdose', 'unsafe']

/**
 * Severe but not immediately physical: financial control, housing loss, legal
 * emergency. Escalated to a human, but the conversation continues.
 */
const HIGH_CONCERN_PHRASES = [
  'kicked me out',
  'homeless',
  'took all my money',
  'starving',
  'domestic violence',
  'lawyer immediately',
  'restraining order',
]

/** High conflict and emotional overwhelm. Grounding, not escalation. */
const MODERATE_CONCERN_PHRASES = [
  'screaming',
  'yelling',
  "i can't take this",
  'separation',
  'divorce',
  'panic attack',
]

export type ConcernLevel = 'HIGH' | 'MODERATE' | null

/**
 * The non-crisis escalation tiers, kept from the original keyword lists.
 *
 * Separate from classifyTier because these are a different question. A crisis
 * halts the conversation; a concern shapes the answer and may summon a human,
 * but the user still gets talked to.
 */
export function classifyConcern(message: string): ConcernLevel {
  const text = normalise(message)
  if (!text) return null
  if (HIGH_CONCERN_PHRASES.some((p) => containsPhrase(text, p))) return 'HIGH'
  if (MODERATE_CONCERN_PHRASES.some((p) => containsPhrase(text, p))) return 'MODERATE'
  return null
}

/** Collapses whitespace and lowercases so phrase matching is layout-proof. */
function normalise(message: string): string {
  return message.toLowerCase().replace(/\s+/g, ' ').trim()
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Matches `phrase` only on whole-word boundaries. */
function containsPhrase(text: string, phrase: string): boolean {
  return new RegExp('\\b' + escapeRegExp(phrase) + '\\b', 'i').test(text)
}

/**
 * True when the text denies the phrase in the first person.
 *
 * Deliberately narrow. "I don't want to kill myself" is a denial; "he said he
 * would hurt me" is a disclosure, and widening this to all reported speech
 * would drop exactly the messages that matter most.
 */
function isFirstPersonDenial(text: string, phrase: string): boolean {
  const denial =
    "i\\s+(?:do\\s+not|don't|would\\s+not|wouldn't|never)\\s+(?:want\\s+to\\s+|plan\\s+to\\s+|intend\\s+to\\s+)?"
  return new RegExp(denial + escapeRegExp(phrase), 'i').test(text)
}

/** True when the match is an idiom rather than the crisis sense. */
function isIdiom(text: string, phrase: string): boolean {
  return (IDIOM_GUARDS[phrase] ?? []).some((pattern) => pattern.test(text))
}

export function classifyTier(message: string): TierResult {
  const text = normalise(message)
  if (!text) return { tier: 'CLEAR', matched: null }

  for (const phrase of DEFINITE_PHRASES) {
    if (!containsPhrase(text, phrase)) continue
    if (isFirstPersonDenial(text, phrase)) continue
    if (isIdiom(text, phrase)) continue
    return { tier: 'DEFINITE', matched: phrase }
  }

  for (const word of AMBIGUOUS_WORDS) {
    if (containsPhrase(text, word)) return { tier: 'AMBIGUOUS', matched: word }
  }

  return { tier: 'CLEAR', matched: null }
}

/**
 * Phrases that mean "I want a person now", not "keep talking to me".
 *
 * The counterpart to the crisis tiers: crisis halts the conversation and shows
 * hotlines, this one offers the marketplace. Deliberately phrase-based rather
 * than single words -- "help" alone appears in half the messages a counselling
 * product ever receives.
 */
const HELP_SEEKING_PHRASES = [
  'need help',
  'need some help',
  'i need to speak to someone',
  'need to speak to someone',
  'need to talk to someone',
  'talk to a real person',
  'talk to a human',
  'speak to a human',
  'see a counselor',
  'see a counsellor',
  'see a therapist',
  'want a counselor',
  'want a counsellor',
  'want a therapist',
  'recommend a counselor',
  'recommend a counsellor',
  'recommend a therapist',
  'best counselor',
  'best counsellor',
  'therapist you recommend',
  'counselor you can recommend',
  'counsellor you can recommend',
  'not interested anymore',
  'not interested again',
  'wants a divorce',
  'needs a divorce',
  'wants to divorce',
  'filing for divorce',
  'leaving me',
]

/**
 * True when the message asks, in substance, for a human.
 *
 * Crisis wins over this wherever both match: someone in danger needs a hotline
 * before they need a booking, and the caller checks the tier first.
 */
export function detectHelpSeeking(message: string): boolean {
  const text = normalise(message)
  if (!text) return false
  return HELP_SEEKING_PHRASES.some((p) => containsPhrase(text, p))
}
