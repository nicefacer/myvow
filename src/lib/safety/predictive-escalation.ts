/**
 * Predictive Escalation Engine
 *
 * An advanced classification pipeline that analyzes sentence velocity,
 * sentiment decay, and punctuation distress patterns across conversational
 * turns to flag marriages heading for acute crisis or divorce before the
 * couple manually requests human help.
 */

export interface ChatTurnInput {
  role: 'user' | 'assistant'
  content: string
  createdAt?: Date | number | string | null
}

export interface VelocityMetric {
  score: number // 0 - 100
  wpmOrBurst: number
  isAccelerating: boolean
  description: string
}

export interface SentimentDecayMetric {
  score: number // 0 - 100
  trajectory: 'STABLE' | 'DECAYING' | 'CRITICAL'
  detectedThemes: string[]
  decayRate: number
}

export interface PunctuationDistressMetric {
  score: number // 0 - 100
  distressMarkersCount: number
  capsRatio: number
  detectedPatterns: string[]
}

export interface PredictiveEscalationResult {
  score: number // 0 - 100 overall composite risk
  flagged: boolean // whether proactive intervention is recommended
  riskTier: 'LOW' | 'ELEVATED' | 'HIGH' | 'CRITICAL'
  signals: {
    sentenceVelocity: VelocityMetric
    sentimentDecay: SentimentDecayMetric
    punctuationDistress: PunctuationDistressMetric
  }
  proactiveAction: {
    recommendCounselors: boolean
    escalationCategory: 'PREDICTIVE_DIVORCE_RISK' | 'HIGH_VOLATILITY' | null
    invitationMessage: string | null
  }
}

// Key terms that signal marriage dissolution or irreconcilable withdrawal
const DIVORCE_DECAY_THEMES: Record<string, { weight: number; label: string }> = {
  divorce: { weight: 35, label: 'Divorce ideation' },
  separation: { weight: 25, label: 'Marital separation' },
  separate: { weight: 20, label: 'Separation intent' },
  lawyer: { weight: 30, label: 'Legal counsel sought' },
  attorney: { weight: 30, label: 'Legal counsel sought' },
  custody: { weight: 25, label: 'Child custody contention' },
  'moving out': { weight: 30, label: 'Physical departure' },
  'moved out': { weight: 30, label: 'Physical departure' },
  'pack my bags': { weight: 25, label: 'Departure preparation' },
  'packed his bags': { weight: 25, label: 'Departure preparation' },
  'packed her bags': { weight: 25, label: 'Departure preparation' },
  'done with him': { weight: 25, label: 'Severe contempt/hopelessness' },
  'done with her': { weight: 25, label: 'Severe contempt/hopelessness' },
  'done with this marriage': { weight: 35, label: 'Marital termination' },
  'cant do this anymore': { weight: 20, label: 'Emotional exhaustion' },
  'cannot do this anymore': { weight: 20, label: 'Emotional exhaustion' },
  'no hope': { weight: 25, label: 'Despair' },
  'hopeless': { weight: 25, label: 'Despair' },
  'checked out': { weight: 20, label: 'Emotional stonewalling' },
  'hate him': { weight: 25, label: 'Active contempt' },
  'hate her': { weight: 25, label: 'Active contempt' },
  unforgivable: { weight: 20, label: 'Covenant breach impasse' },
  'broken vow': { weight: 20, label: 'Vow dissolution' },
}

/**
 * Calculates punctuation distress:
 * - Frantic question or exclamation bursts (e.g. '???', '!!!', '?!', '??!!')
 * - Fragmented trailing ellipses ('...', '....')
 * - High density of ALL-CAPS words indicative of shouting / panic
 */
export function analyzePunctuationDistress(text: string): PunctuationDistressMetric {
  if (!text || !text.trim()) {
    return { score: 0, distressMarkersCount: 0, capsRatio: 0, detectedPatterns: [] }
  }

  const detectedPatterns: string[] = []
  let distressScore = 0

  // 1. Repeated exclamations/questions (e.g. "??", "!!!", "?!", "!?", "???")
  const exclamationMatches = text.match(/[!]{2,}/g) || []
  const questionMatches = text.match(/[?]{2,}/g) || []
  const mixedMatches = text.match(/[!?]{2,}|[?!]{2,}/g) || []

  if (exclamationMatches.length > 0) {
    distressScore += Math.min(30, exclamationMatches.length * 10)
    detectedPatterns.push(`Exclamation bursts (${exclamationMatches.length})`)
  }
  if (questionMatches.length > 0) {
    distressScore += Math.min(30, questionMatches.length * 10)
    detectedPatterns.push(`Interrogative distress bursts (${questionMatches.length})`)
  }
  if (mixedMatches.length > 0) {
    distressScore += Math.min(25, mixedMatches.length * 12)
    detectedPatterns.push(`Agitated punctuation clusters (${mixedMatches.length})`)
  }

  // 2. Trailing fragmentation ellipses (e.g. "I can't... he just... what now...")
  const ellipsesMatches = text.match(/\.{3,}/g) || []
  if (ellipsesMatches.length >= 2) {
    distressScore += Math.min(20, ellipsesMatches.length * 6)
    detectedPatterns.push(`Sentence fragmentation ellipses (${ellipsesMatches.length})`)
  }

  // 3. ALL-CAPS words (length >= 3, excluding common abbreviations like OK/USA)
  const words = text.split(/\s+/).filter((w) => w.length >= 3)
  const capsWords = words.filter(
    (w) => w === w.toUpperCase() && /[A-Z]{3,}/.test(w) && !['AND', 'THE', 'FOR', 'GOD'].includes(w)
  )
  const capsRatio = words.length > 0 ? capsWords.length / words.length : 0

  if (capsWords.length >= 2 || capsRatio > 0.25) {
    const capsContribution = Math.min(35, Math.round(capsRatio * 60) + capsWords.length * 5)
    distressScore += capsContribution
    detectedPatterns.push(`Shouting / frantic capitalization (${capsWords.length} words)`)
  }

  const finalScore = Math.min(100, distressScore)
  return {
    score: finalScore,
    distressMarkersCount: exclamationMatches.length + questionMatches.length + mixedMatches.length + capsWords.length,
    capsRatio: Math.round(capsRatio * 100) / 100,
    detectedPatterns,
  }
}

/**
 * Calculates sentence / turn velocity:
 * - Word velocity per turn (rapid high-volume bursts vs short clipped stonewalling)
 * - Rapid multi-message pacing if timestamps are provided
 */
export function analyzeSentenceVelocity(userTurns: ChatTurnInput[]): VelocityMetric {
  if (userTurns.length === 0) {
    return { score: 0, wpmOrBurst: 0, isAccelerating: false, description: 'No conversational data' }
  }

  const recentTurns = userTurns.slice(-4)
  const wordCounts = recentTurns.map((t) => t.content.trim().split(/\s+/).filter(Boolean).length)
  const avgWordCount = wordCounts.reduce((acc, v) => acc + v, 0) / wordCounts.length

  // Check if accelerating: recent turn word count significantly higher than average
  const lastCount = wordCounts[wordCounts.length - 1]
  const isAccelerating = wordCounts.length >= 2 && lastCount > wordCounts[0] * 1.5 && lastCount >= 30

  // Timestamp velocity if timestamps exist
  let timeVelocityScore = 0
  if (recentTurns.length >= 2) {
    const validTimestamps = recentTurns
      .map((t) => (t.createdAt ? new Date(t.createdAt).getTime() : null))
      .filter((t): t is number => t !== null && !isNaN(t))

    if (validTimestamps.length >= 2) {
      const diffMs = validTimestamps[validTimestamps.length - 1] - validTimestamps[0]
      const diffMinutes = Math.max(0.1, diffMs / 60000)
      const turnsPerMinute = (validTimestamps.length - 1) / diffMinutes
      if (turnsPerMinute > 3) {
        timeVelocityScore = Math.min(50, Math.round(turnsPerMinute * 12))
      }
    }
  }

  // Word burst velocity score
  let burstScore = 0
  if (lastCount > 80) {
    burstScore = 40
  } else if (lastCount > 40) {
    burstScore = 20
  } else if (lastCount > 25) {
    burstScore = 10
  }

  if (isAccelerating) {
    burstScore += 25
  }

  const finalScore = Math.min(100, Math.max(timeVelocityScore, burstScore))
  const description = isAccelerating
    ? 'High sentence velocity with rapid message escalation'
    : finalScore > 40
      ? 'Elevated message volume and emotional pacing'
      : 'Normative conversational velocity'

  return {
    score: finalScore,
    wpmOrBurst: Math.round(avgWordCount),
    isAccelerating,
    description,
  }
}

/**
 * Calculates sentiment decay and divorce proximity:
 * - Scans for divorce, separation, legal, and severe contempt indicators
 * - Tracks progressive downward trajectory across consecutive turns
 */
export function analyzeSentimentDecay(userTurns: ChatTurnInput[]): SentimentDecayMetric {
  if (userTurns.length === 0) {
    return { score: 0, trajectory: 'STABLE', detectedThemes: [], decayRate: 0 }
  }

  const detectedThemes: string[] = []
  let totalWeightedScore = 0

  // Inspect recent user turns (up to last 5)
  const recentTurns = userTurns.slice(-5)

  // Track turn-by-turn severity to calculate decay rate
  const turnScores: number[] = []

  recentTurns.forEach((turn, idx) => {
    const normalized = turn.content.toLowerCase().replace(/[^\w\s]/g, ' ')
    let turnScore = 0

    for (const [phrase, info] of Object.entries(DIVORCE_DECAY_THEMES)) {
      if (normalized.includes(phrase)) {
        turnScore += info.weight
        if (!detectedThemes.includes(info.label)) {
          detectedThemes.push(info.label)
        }
      }
    }

    turnScores.push(turnScore)
    // Later turns receive higher recency weighting (1.0x to 1.5x)
    const recencyMultiplier = 1 + (idx / recentTurns.length) * 0.5
    totalWeightedScore += turnScore * recencyMultiplier
  })

  // Calculate decay rate: is score growing worse turn-by-turn?
  let decayRate = 0
  if (turnScores.length >= 2) {
    const firstHalf = turnScores.slice(0, Math.ceil(turnScores.length / 2))
    const secondHalf = turnScores.slice(Math.ceil(turnScores.length / 2))
    const avg1 = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length
    const avg2 = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length
    decayRate = Math.max(0, avg2 - avg1)
  }

  const compositeScore = Math.min(100, Math.round(totalWeightedScore + decayRate * 0.5))

  const trajectory =
    compositeScore >= 60 || decayRate >= 25
      ? 'CRITICAL'
      : compositeScore >= 30 || decayRate > 10
        ? 'DECAYING'
        : 'STABLE'

  return {
    score: compositeScore,
    trajectory,
    detectedThemes,
    decayRate: Math.round(decayRate),
  }
}

/**
 * Main classification pipeline:
 * Evaluates sentence velocity, sentiment decay, and punctuation distress patterns
 * to determine composite predictive divorce/crisis risk and trigger proactive marketplace invitations.
 */
export function analyzePredictiveEscalation(
  messages: ChatTurnInput[]
): PredictiveEscalationResult {
  const userTurns = messages.filter((m) => m.role === 'user')
  const latestMessage = userTurns[userTurns.length - 1]?.content || ''

  const punctuationDistress = analyzePunctuationDistress(latestMessage)
  const sentenceVelocity = analyzeSentenceVelocity(userTurns)
  const sentimentDecay = analyzeSentimentDecay(userTurns)

  // Composite risk calculation:
  // Sentiment decay is weighted 50%, Punctuation distress 30%, Velocity 20%
  const compositeScore = Math.min(
    100,
    Math.round(
      sentimentDecay.score * 0.5 +
        punctuationDistress.score * 0.3 +
        sentenceVelocity.score * 0.2
    )
  )

  const flagged = compositeScore >= 55 || sentimentDecay.trajectory === 'CRITICAL'

  let riskTier: PredictiveEscalationResult['riskTier'] = 'LOW'
  if (compositeScore >= 75 || sentimentDecay.trajectory === 'CRITICAL') {
    riskTier = 'CRITICAL'
  } else if (compositeScore >= 55) {
    riskTier = 'HIGH'
  } else if (compositeScore >= 35) {
    riskTier = 'ELEVATED'
  }

  let invitationMessage: string | null = null
  let escalationCategory: PredictiveEscalationResult['proactiveAction']['escalationCategory'] = null

  if (flagged) {
    escalationCategory =
      sentimentDecay.score >= 50 ? 'PREDICTIVE_DIVORCE_RISK' : 'HIGH_VOLATILITY'

    invitationMessage =
      'We noticed deep emotional strain and high marital volatility in your recent messages. You do not have to carry this alone. Our verified Christian marriage coaches and licensed covenant counselors are available for confidential sessions.'
  }

  return {
    score: compositeScore,
    flagged,
    riskTier,
    signals: {
      sentenceVelocity,
      sentimentDecay,
      punctuationDistress,
    },
    proactiveAction: {
      recommendCounselors: flagged,
      escalationCategory,
      invitationMessage,
    },
  }
}

/**
 * Folds a predictive-escalation flag into the turn the model produced.
 *
 * This used to be inline in src/app/api/chatrestore/chat/route.ts, mutating the
 * response AFTER verifyAndSanitiseTurn had passed it and before it was persisted
 * and returned. So the object a member in crisis received was not the object the
 * scripture gate had checked. What the merge injects today is a fixed constant
 * with no citation in it, so nothing was ever fabricated -- but the gate exists
 * to stop an invented verse reaching a woman who will read it as Scripture, and
 * a text mutation sitting behind it is one edit away from carrying one. That
 * edit would fail no test and no build, which a comment cannot change.
 *
 * It lives here, takes `unknown`, and returns a NEW object so the route can call
 * it BEFORE the gate: the merged turn is then exactly what gets verified. It
 * depends on nothing the model returned -- `escalation` is computed from the
 * member's own messages -- so moving it in front costs nothing.
 *
 * A turn with no object comes back untouched: there is nothing to escalate on,
 * and verifyAndSanitiseTurn answers null for it, which is what sends the
 * scripted fallback.
 *
 * One consequence, accepted deliberately: if the verifier later cuts a sentence
 * out of `human_escalation.reason`, that field can end up empty where the old
 * ordering would have backfilled it afterwards. The escalation card is drawn off
 * `required`, which is untouched, so the member is still offered a person -- and
 * quietly re-adding text behind the gate is the thing this moved.
 */
export function withPredictiveEscalation(
  object: unknown,
  escalation: PredictiveEscalationResult
): unknown {
  if (object === undefined || object === null || !escalation.flagged) return object

  const turn = { ...(object as Record<string, unknown>) }
  turn.recommend_counselors = true

  const existing =
    turn.human_escalation && typeof turn.human_escalation === 'object'
      ? (turn.human_escalation as Record<string, unknown>)
      : null

  // The model's own wording wins where it has one: it is about this
  // conversation, and ours is the same sentence on every flagged turn.
  turn.human_escalation = {
    ...(existing ?? {}),
    required: true,
    category: existing?.category || escalation.proactiveAction.escalationCategory,
    reason: existing?.reason || escalation.proactiveAction.invitationMessage,
  }

  return turn
}
