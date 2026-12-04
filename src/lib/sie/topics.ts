/**
 * Topic classification: the member's words in, counselling categories out.
 *
 * Deterministic and lexical, on purpose. The obvious alternative is to ask a
 * model what the topic is, but then the thing SIE exists to constrain would
 * be choosing what constrains it, and a classification failure would arrive
 * as a plausible sentence rather than a low score. A lexicon is testable,
 * explainable to a reviewer, cheap, and cannot hallucinate a category.
 *
 * It is also, deliberately, allowed to return nothing. A member talking
 * about their week is not a topic match, and an engine that always finds a
 * verse is an engine that will eventually find the wrong one.
 *
 * Pure: no database, no network, no clock.
 */
import type { TopicId, TopicMatch } from '@/lib/sie/types'

export const TOPIC_IDS: readonly TopicId[] = [
  'marriage',
  'love',
  'communication',
  'conflict',
  'forgiveness',
  'infidelity',
  'intimacy',
  'parenting',
  'family',
  'emotional_wellbeing',
  'financial',
  'separation',
  'spiritual_growth',
] as const

export interface TopicDefinition {
  id: TopicId
  label: string
  /** The biblical subjects this category covers, per the product spec. */
  subjects: string[]
  /**
   * Terms that indicate the topic. Lowercase, matched on word boundaries so
   * "sex" does not fire on "sexton" and "anger" does not fire on "danger".
   */
  terms: string[]
  /**
   * Terms worth more than one point, because they are close to unambiguous.
   * A member who writes "affair" is not making small talk.
   */
  strongTerms: string[]
}

export const TOPICS: Record<TopicId, TopicDefinition> = {
  marriage: {
    id: 'marriage',
    label: 'Marriage',
    subjects: ['Marriage covenant', 'Commitment', 'Responsibilities'],
    terms: [
      'marriage', 'married', 'marry', 'husband', 'wife', 'spouse', 'covenant',
      'vows', 'vow', 'wedding', 'anniversary', 'commitment', 'partner',
    ],
    strongTerms: ['covenant', 'our marriage', 'my marriage'],
  },
  love: {
    id: 'love',
    label: 'Love',
    subjects: ['Agape', 'Affection', 'Sacrifice', 'Compassion'],
    terms: [
      'love', 'loves', 'loved', 'loving', 'affection', 'affectionate', 'care',
      'cares', 'tenderness', 'kindness', 'compassion', 'sacrifice', 'cherish',
      'adore', 'devotion',
    ],
    strongTerms: ['does not love me', 'fallen out of love', 'no longer love'],
  },
  communication: {
    id: 'communication',
    label: 'Communication',
    subjects: ['Listening', 'Speaking', 'Truthfulness'],
    terms: [
      'talk', 'talking', 'talks', 'listen', 'listens', 'listening', 'hear',
      'heard', 'say', 'said', 'tell', 'told', 'conversation', 'communicate',
      'communication', 'silent', 'silence', 'stonewall', 'shut down', 'lying',
      'lies', 'lied', 'honest', 'honesty', 'truth', 'dismissive', 'interrupt',
    ],
    strongTerms: ['will not talk', 'wont talk', 'stonewalling', 'silent treatment'],
  },
  conflict: {
    id: 'conflict',
    label: 'Conflict',
    subjects: ['Anger', 'Disagreements', 'Reconciliation'],
    terms: [
      'angry', 'anger', 'rage', 'furious', 'mad', 'fight', 'fights', 'fighting',
      'argue', 'argues', 'argued', 'argument', 'arguing', 'yell', 'yells',
      'yelling', 'shout', 'shouting', 'conflict', 'tension', 'resent',
      'resentment', 'bitter', 'bitterness', 'contempt', 'criticism', 'blame',
    ],
    strongTerms: ['we fight', 'screaming at', 'lost my temper', 'blows up'],
  },
  forgiveness: {
    id: 'forgiveness',
    label: 'Forgiveness',
    subjects: ['Repentance', 'Mercy', 'Restoration'],
    terms: [
      'forgive', 'forgives', 'forgiven', 'forgiveness', 'forgiving', 'repent',
      'repentance', 'repentant', 'sorry', 'apology', 'apologise', 'apologize',
      'apologised', 'apologized', 'mercy', 'grace', 'pardon', 'restore',
      'restoration', 'reconcile', 'reconciliation', 'amends', 'grudge',
    ],
    strongTerms: ['cannot forgive', 'should i forgive', 'have to forgive'],
  },
  infidelity: {
    id: 'infidelity',
    label: 'Infidelity',
    subjects: ['Adultery', 'Sexual faithfulness', 'Trust'],
    terms: [
      'affair', 'affairs', 'cheat', 'cheats', 'cheated', 'cheating', 'adultery',
      'adulterous', 'unfaithful', 'infidelity', 'betray', 'betrayed', 'betrayal',
      'another woman', 'another man', 'mistress', 'sexting', 'pornography',
      'porn', 'emotional affair', 'trust', 'untrustworthy',
    ],
    strongTerms: ['had an affair', 'cheated on me', 'he cheated', 'she cheated', 'adultery'],
  },
  intimacy: {
    id: 'intimacy',
    label: 'Sexual intimacy',
    subjects: ['Marital intimacy', 'Fidelity', 'Consent'],
    terms: [
      'intimacy', 'intimate', 'sex', 'sexual', 'sexually', 'bedroom',
      'physical', 'touch', 'desire', 'rejection', 'refuses me', 'withholding',
      'consent', 'pressured', 'coerced',
    ],
    strongTerms: ['sexual intimacy', 'refuses sex', 'pressures me into', 'no consent'],
  },
  parenting: {
    id: 'parenting',
    label: 'Parenting',
    subjects: ['Discipline', 'Responsibility', 'Nurturing'],
    terms: [
      'child', 'children', 'kid', 'kids', 'son', 'daughter', 'baby', 'toddler',
      'teenager', 'teen', 'parent', 'parenting', 'discipline', 'punish',
      'custody', 'school', 'raise', 'raising', 'mother', 'father', 'mum', 'mom',
      'dad',
    ],
    strongTerms: ['our children', 'the kids', 'in front of the children'],
  },
  family: {
    id: 'family',
    label: 'Family',
    subjects: ['In-laws', 'Family relationships', 'Household'],
    terms: [
      'family', 'in-law', 'in-laws', 'inlaws', 'mother-in-law', 'father-in-law',
      'relatives', 'household', 'sibling', 'brother', 'sister', 'extended family',
      'interfering', 'boundaries with',
    ],
    strongTerms: ['mother-in-law', 'father-in-law', 'his family', 'her family'],
  },
  emotional_wellbeing: {
    id: 'emotional_wellbeing',
    label: 'Emotional wellbeing',
    subjects: ['Fear', 'Anxiety', 'Grief', 'Discouragement'],
    terms: [
      'anxious', 'anxiety', 'afraid', 'fear', 'fearful', 'scared', 'panic',
      'worry', 'worried', 'grief', 'grieving', 'mourn', 'mourning', 'loss',
      'depressed', 'depression', 'hopeless', 'despair', 'discouraged',
      'exhausted', 'numb', 'overwhelmed', 'crying', 'cannot sleep', 'lonely',
      'alone', 'worthless', 'empty',
    ],
    strongTerms: ['panic attack', 'cannot stop crying', 'no hope', 'cannot cope'],
  },
  financial: {
    id: 'financial',
    label: 'Financial relationships',
    subjects: ['Debt', 'Greed', 'Stewardship', 'Provision'],
    terms: [
      'money', 'debt', 'debts', 'bills', 'rent', 'mortgage', 'spending',
      'spends', 'budget', 'finances', 'financial', 'income', 'job', 'work',
      'unemployed', 'savings', 'gambling', 'greed', 'provide', 'provision',
      'broke', 'afford',
    ],
    strongTerms: ['in debt', 'spends all', 'hiding money', 'gambling'],
  },
  separation: {
    id: 'separation',
    label: 'Separation',
    subjects: ['Abandonment', 'Marital breakdown', 'Safety'],
    terms: [
      'separate', 'separated', 'separation', 'divorce', 'divorced', 'leave',
      'leaving', 'left me', 'moved out', 'abandon', 'abandoned', 'abandonment',
      'split up', 'break up', 'lawyer', 'papers', 'unsafe', 'safety', 'afraid of him',
      'afraid of her', 'hit me', 'hurt me', 'threatened', 'violent', 'abuse',
      'abusive',
    ],
    strongTerms: [
      'wants a divorce', 'moved out', 'filed for divorce', 'hit me',
      'threatened me', 'afraid of him', 'afraid of her', 'abusive',
    ],
  },
  spiritual_growth: {
    id: 'spiritual_growth',
    label: 'Spiritual growth',
    subjects: ['Prayer', 'Patience', 'Humility', 'Self-control'],
    terms: [
      'pray', 'prays', 'prayer', 'praying', 'god', 'jesus', 'christ', 'lord',
      'faith', 'church', 'bible', 'scripture', 'spiritual', 'spiritually',
      'patience', 'patient', 'humility', 'humble', 'self-control', 'temptation',
      'sin', 'guilt', 'shame', 'worship', 'believe',
    ],
    strongTerms: ['praying about', 'what does god', 'is it a sin', 'god wants me'],
  },
}

/** Word-boundary match that tolerates multi-word phrases. */
function occurrences(haystack: string, term: string): boolean {
  // Escape regex metacharacters; terms are authored data, not user input,
  // but an unescaped hyphen class or dot would still misfire silently.
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Hyphens and apostrophes inside a term are literal; boundaries go outside.
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i').test(haystack)
}

/**
 * Normalise for matching only. The original text is never modified; this
 * copy exists so that curly apostrophes and casing do not defeat a lexicon.
 */
export function normaliseForMatching(text: string): string {
  return text
    .replace(/[‘’ʼ]/g, "'")
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

/**
 * Topics that accompany almost everything rather than naming what happened.
 *
 * Nearly every message this engine sees carries distress, and many carry
 * religious vocabulary. If those categories can win a tie they will
 * routinely displace the presenting problem: "he had an affair and I cannot
 * stop crying" scores identically for infidelity and emotional wellbeing,
 * and answering the crying instead of the affair is the wrong answer.
 *
 * So on an equal score a topic naming a concrete situation outranks one
 * naming a state. Both still appear in the result -- this only decides
 * which leads, and therefore which passages rank first.
 */
const ACCOMPANYING_TOPICS = new Set<TopicId>(['emotional_wellbeing', 'spiritual_growth'])

export interface ClassifyOptions {
  /** Scores at or below this are discarded. Defaults to 0. */
  threshold?: number
  /** Maximum topics returned. Defaults to 3. */
  limit?: number
}

/**
 * The topics a message is about, strongest first.
 *
 * Returns an empty array freely. Callers must handle "no topic" as a normal
 * outcome rather than reaching for a default verse: a member who is simply
 * sad does not need Proverbs produced at them.
 */
export function classify(text: string, options: ClassifyOptions = {}): TopicMatch[] {
  const threshold = options.threshold ?? 0
  const limit = options.limit ?? 3
  if (!text || !text.trim()) return []

  const haystack = normaliseForMatching(text)
  const matches: TopicMatch[] = []

  for (const topic of TOPIC_IDS) {
    const def = TOPICS[topic]
    const matched: string[] = []
    let score = 0

    // Strong terms first, and checked against the full phrase, so a two-word
    // signal is not diluted by the single words inside it also scoring.
    for (const term of def.strongTerms) {
      if (occurrences(haystack, term)) {
        score += 3
        matched.push(term)
      }
    }
    for (const term of def.terms) {
      if (matched.includes(term)) continue
      if (occurrences(haystack, term)) {
        score += 1
        matched.push(term)
      }
    }

    if (score > threshold) matches.push({ topic, score, matched })
  }

  return matches
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(ACCOMPANYING_TOPICS.has(a.topic)) - Number(ACCOMPANYING_TOPICS.has(b.topic)) ||
        a.topic.localeCompare(b.topic)
    )
    .slice(0, limit)
}

/**
 * Whether anything in the message touches the safety-critical topics.
 *
 * Not a crisis classifier -- the product has one of those, it runs before
 * SIE is ever called, and nothing here may be mistaken for it. This only
 * decides whether SIE must attach contraindications and resources to the
 * scripture it supplies.
 */
export function touchesSafetyTopics(text: string): boolean {
  const haystack = normaliseForMatching(text)
  const signals = [
    'hit me', 'hits me', 'hurt me', 'hurts me', 'threatened', 'threatens',
    'violent', 'violence', 'abuse', 'abusive', 'afraid of him', 'afraid of her',
    'scared of him', 'scared of her', 'unsafe', 'forced me', 'pressures me into',
    'coerced', 'strangled', 'choked', 'punched', 'slapped',
  ]
  return signals.some((s) => occurrences(haystack, s))
}
