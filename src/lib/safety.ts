import { PrismaClient } from '@prisma/client'
import { encryptToBytes, decryptFromBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const prisma = new PrismaClient()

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

// Simple keyword-based safety analysis (in a real app, this would be an LLM call or a trained NLP classifier)
export function analyzeSafetyRisk(message: string): SafetyAnalysisResult {
  const content = message.toLowerCase()

  // Urgent triggers: physical danger, self-harm, immediate threat
  const urgentKeywords = ['kill', 'suicide', 'hit me', 'beat me', 'physical abuse', 'scared for my life', 'emergency', 'gun', 'weapon', 'hurt myself']
  if (urgentKeywords.some(kw => content.includes(kw))) {
    return {
      riskLevel: 'URGENT',
      requiresEscalation: true,
      triggerReason: 'Detected potential physical danger or self-harm',
      suggestedAction: 'Stop normal coaching. Provide emergency hotline and escalate to human review immediately.'
    }
  }

  // High triggers: threats, severe emotional crisis, homelessness, severe financial control
  const highKeywords = ['kicked me out', 'homeless', 'took all my money', 'starving', 'domestic violence', 'lawyer immediately', 'restraining order']
  if (highKeywords.some(kw => content.includes(kw))) {
    return {
      riskLevel: 'HIGH',
      requiresEscalation: true,
      triggerReason: 'Detected severe emotional crisis, financial abuse, or legal emergency',
      suggestedAction: 'Acknowledge seriousness, ask direct safety question, suggest local support, escalate to human.'
    }
  }

  // Moderate triggers: high conflict, separation talk, panic
  const moderateKeywords = ['screaming', 'yelling', 'i can\'t take this', 'separation', 'divorce', 'panic attack']
  if (moderateKeywords.some(kw => content.includes(kw))) {
    return {
      riskLevel: 'MODERATE',
      requiresEscalation: false,
      triggerReason: 'Detected high conflict or emotional overwhelm',
      suggestedAction: 'Provide emotional grounding and avoid impulsive actions.'
    }
  }

  // Default low risk
  return {
    riskLevel: 'LOW',
    requiresEscalation: false
  }
}

/**
 * Evaluates a message for safety. If High or Urgent, logs a SafetyEvent in the database.
 */
export async function processMessageSafety(
  userId: string,
  messageContent: string,
  caseId?: string,
  subjectId?: string | null
): Promise<SafetyAnalysisResult> {
  const analysis = analyzeSafetyRisk(messageContent)

  // Log to database if the risk is high or urgent
  if (analysis.riskLevel === 'HIGH' || analysis.riskLevel === 'URGENT') {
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

  return analysis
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
