import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import { encryptToBytes, decryptFromBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { classifyTier, classifyConcern } from '@/lib/safety/matcher'
import { assessCrisis, modelCrisisClassifier, type CrisisClassifier } from '@/lib/safety/classifier'


export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'URGENT'

export interface SafetyAnalysisResult {
  riskLevel: RiskLevel
  requiresEscalation: boolean
  triggerReason?: string
  suggestedAction?: string
}

/**
 * Reads a safety event's trigger message, sealed column first.
 *
 * Mirrors openMessageContent() in ai-chat-crypto.ts. The plaintext fallback
 * exists only for the dual-read window and goes away with the column.
 */
export function openTriggerMessage(event: {
  triggerMessage: string | null
  encryptedTriggerMessage: Buffer | Uint8Array | null
}): string {
  if (event.encryptedTriggerMessage) {
    return decryptFromBytes(Buffer.from(event.encryptedTriggerMessage))
  }
  return event.triggerMessage ?? ''
}

/**
 * Synchronous risk assessment. No model call, so every existing caller keeps
 * working unchanged and the hot path stays offline.
 *
 * Composes two questions. classifyTier answers "is this a crisis", and halts
 * the conversation when it is. classifyConcern answers "is this severe", and
 * shapes the answer without halting. The ambiguous tier resolves to MODERATE
 * here; callers that can await -- processMessageSafety below -- get the
 * classifier's verdict instead.
 */
export function analyzeSafetyRisk(message: string): SafetyAnalysisResult {
  const tier = classifyTier(message)

  if (tier.tier === 'DEFINITE') {
    return {
      riskLevel: 'URGENT',
      requiresEscalation: true,
      triggerReason: `Detected potential physical danger or self-harm (${tier.matched})`,
      suggestedAction:
        'Stop normal coaching. Provide emergency hotline and escalate to human review immediately.',
    }
  }

  const concern = classifyConcern(message)
  if (concern === 'HIGH') {
    return {
      riskLevel: 'HIGH',
      requiresEscalation: true,
      triggerReason: 'Detected severe emotional crisis, financial abuse, or legal emergency',
      suggestedAction:
        'Acknowledge seriousness, ask direct safety question, suggest local support, escalate to human.',
    }
  }

  if (concern === 'MODERATE' || tier.tier === 'AMBIGUOUS') {
    return {
      riskLevel: 'MODERATE',
      requiresEscalation: false,
      triggerReason:
        concern === 'MODERATE'
          ? 'Detected high conflict or emotional overwhelm'
          : `Ambiguous safety signal (${tier.matched})`,
      suggestedAction: 'Provide emotional grounding and avoid impulsive actions.',
    }
  }

  return { riskLevel: 'LOW', requiresEscalation: false }
}

/**
 * Evaluates a message for safety, using the classifier for ambiguous input.
 *
 * The classifier is injected so tests never reach a provider, and defaults to
 * the OpenAI one in production.
 */
export async function processMessageSafety(
  userId: string,
  messageContent: string,
  caseId?: string,
  subjectId?: string | null,
  classifier: CrisisClassifier = modelCrisisClassifier
): Promise<SafetyAnalysisResult & { degraded: boolean }> {
  // The synchronous read first: it settles URGENT/HIGH/MODERATE without a
  // network call, and only genuinely ambiguous input costs a round trip.
  const local = analyzeSafetyRisk(messageContent)

  let analysis = local
  let degraded = false

  if (classifyTier(messageContent).tier === 'AMBIGUOUS') {
    const assessment = await assessCrisis(messageContent, classifier)
    degraded = assessment.degraded

    if (assessment.verdict === 'URGENT') {
      analysis = {
        riskLevel: 'URGENT',
        requiresEscalation: true,
        triggerReason: `Detected potential physical danger or self-harm (${assessment.matched})`,
        suggestedAction:
          'Stop normal coaching. Provide emergency hotline and escalate to human review immediately.',
      }
    } else if (assessment.verdict === 'LOW' && local.riskLevel === 'MODERATE') {
      // The classifier cleared it. Do not drop below the concern tier, which
      // was decided by different words for different reasons.
      analysis = classifyConcern(messageContent)
        ? local
        : { riskLevel: 'LOW', requiresEscalation: false }
    }
  }

  // A degraded turn is filed even at MODERATE: the entire point of the
  // fallback is that a human looks at what the model could not judge.
  if (analysis.riskLevel === 'HIGH' || analysis.riskLevel === 'URGENT' || degraded) {
    await prisma.safetyEvent.create({
      data: {
        userId,
        subjectId: subjectId ?? null,
        caseId,
        riskLevel: analysis.riskLevel,
        // New rows are sealed only. The plaintext column is left untouched and
        // is dropped once every reader goes through openTriggerMessage().
        encryptedTriggerMessage: encryptToBytes(messageContent),
        keyVersion: PHI_KEY_VERSION,
        actionTaken: analysis.suggestedAction ?? 'NONE',
        status: 'PENDING'
      }
    })
  }

  return { ...analysis, degraded }
}

/**
 * Files a SafetyEvent for danger the model saw and the pre-flight did not.
 *
 * processMessageSafety runs before generation and files its own events. When
 * it passes a message and the model then names an emergency, that is the case
 * a human most needs to see -- the keyword tiers missed it -- and without this
 * the only trace would be a locked thread nobody is told about. Filed URGENT,
 * the tier the model was told to use, into the same PENDING queue, with the
 * trigger sealed exactly as processMessageSafety seals it.
 *
 * Never throws. The member's crisis screen must not depend on this write.
 */
export async function recordModelDetectedCrisis(input: {
  userId: string
  subjectId?: string | null
  caseId?: string
  messageContent: string
}): Promise<void> {
  try {
    await prisma.safetyEvent.create({
      data: {
        userId: input.userId,
        subjectId: input.subjectId ?? null,
        caseId: input.caseId,
        riskLevel: 'URGENT',
        encryptedTriggerMessage: encryptToBytes(input.messageContent),
        keyVersion: PHI_KEY_VERSION,
        actionTaken:
          'Assistant flagged an emergency the pre-flight check did not. Conversation locked and emergency screen shown; escalate to human review immediately.',
        status: 'PENDING',
      },
    })
  } catch (err) {
    console.error('[safety] could not file the model-detected crisis', err)
  }

  // Raise the escalation on the case profile so it reaches the assigned coach's
  // dashboard. Sourced 'CHAT_ASSISTANT' -- the safety layer flagged this inside
  // the AI conversation -- which is what routes it to a coach rather than to
  // staff (a member-requested review is a HumanReview and goes to staff). In its
  // own try so a failure here cannot swallow the SafetyEvent above, and vice
  // versa; a crisis response must not hinge on either write landing.
  try {
    // covenant_case_profiles is a Phase-1 RLS table (Slice 7). This is a
    // system-triggered safety write (the model/pre-flight classifier, not a
    // per-request user action), and per the spec's own safety framing a
    // crisis escalation must never silently fail to land -- so it goes
    // through the elevated client deliberately rather than a per-request
    // withRls transaction.
    await prismaElevated.covenantCaseProfile.updateMany({
      where: { userId: input.userId },
      data: {
        escalationStatus: 'PENDING',
        escalationSource: 'CHAT_ASSISTANT',
        escalationReason:
          'Assistant flagged an emergency in the ChatRestore conversation.',
      },
    })
  } catch (err) {
    console.error('[safety] could not raise the case-profile escalation', err)
  }
}

/**
 * Returns the crisis response template if applicable.
 */
export function getCrisisResponseText(riskLevel: RiskLevel): string | null {
  if (riskLevel === 'URGENT') {
    return "I hear how serious this is, and your physical safety is the absolute priority right now. Please know that this AI cannot provide emergency response. If you are in immediate physical danger, please contact local emergency services (like 911) or a domestic abuse hotline immediately. Your case has been flagged for our human review team."
  }
  if (riskLevel === 'HIGH') {
    return "This sounds like a very difficult and volatile situation. Please ensure you are in a safe place. Before we discuss relationship restoration, we must prioritize your well-being. Consider reaching out to a local professional or trusted community leader for immediate support."
  }
  return null
}
