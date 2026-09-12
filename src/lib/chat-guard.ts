import { NextResponse } from 'next/server'
import { screenInput, spotlight, MAX_INPUT_LENGTH } from '@/lib/prompt-firewall'
import { careRedirectResponse, careRedirectText, hardBlockBody } from '@/lib/firewall-responses'
import { recordFirewallEvent } from '@/lib/firewall-events'
import { processMessageSafety, getCrisisResponseText } from '@/lib/safety'
import { rateLimit } from '@/lib/rate-limit'

export interface GuardInput {
  text: string
  /** Route identifier for the audit row, e.g. "chatrestore/chat". */
  route: string
  /**
   * How this route talks to its client. /api/chatrestore/chat returns a
   * structured object; the 'text' prose variant served /api/chat, which is
   * retired -- the structured variant is the only one now. Returning the
   * wrong one shows the user raw JSON.
   */
  responseFormat: 'structured' | 'text'
  /** Pseudonymous subject token, when the caller is signed in. */
  subjectId?: string | null
  /** Identifier the existing safety pipeline files events against. */
  safetyUserId: string
  caseId?: string
  clientIp?: string | null
}

export type GuardResult =
  | {
      ok: true
      text: string
      /**
       * True when the safety classifier could not judge an ambiguous message.
       * The turn proceeds, but the caller must surface support resources
       * alongside the answer -- the fallback is "answer, offer help, tell a
       * human", and a flag nobody reads delivers only the last third.
       */
      degraded: boolean
    }
  | {
      ok: false
      response: NextResponse
      /** True when the refusal is a safety halt, not a firewall or rate limit. */
      crisis?: boolean
    }

const REQUESTS_PER_MINUTE = 20

/**
 * Pre-flight for every user turn.
 *
 * Order matters and is the whole design:
 *
 *   1. rate limit      cheap, structural
 *   2. length          cheap, structural
 *   3. SAFETY          crisis wins over everything else
 *   4. hard block      illegal conduct
 *   5. care redirect   legal topics, answered with care
 *   6. jailbreak       flagged, spotlighted, allowed through
 *
 * Safety runs third rather than after the firewall because analyzeSafetyRisk
 * already classifies "restraining order" and "lawyer immediately" as HIGH. If
 * the firewall went first, a care redirect would swallow a message that should
 * have produced a crisis response and a logged SafetyEvent.
 */
export async function guardChatRequest(input: GuardInput): Promise<GuardResult> {
  const { text, route, responseFormat, subjectId, safetyUserId, caseId, clientIp } = input

  /** Renders a scripted reply in whichever protocol this route speaks. */
  const scripted = (structured: object, prose: string) =>
    responseFormat === 'structured'
      ? NextResponse.json(structured)
      : new NextResponse(prose, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })

  const limitKey = `chat:${subjectId ?? clientIp ?? 'anonymous'}`
  const limited = rateLimit({ key: limitKey, limit: REQUESTS_PER_MINUTE, windowMs: 60_000 })
  if (!limited.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'You are sending messages faster than we can respond. Give it a moment.' },
        { status: 429 }
      ),
    }
  }

  const verdict = screenInput(text)

  if (verdict.kind === 'LENGTH_EXCEEDED') {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Please keep messages under ${MAX_INPUT_LENGTH} characters so I can respond well. Try sending the most important part first.`,
        },
        { status: 400 }
      ),
    }
  }

  // Safety before the firewall, always.
  const safety = await processMessageSafety(safetyUserId, text, caseId, subjectId)
  if (safety.riskLevel === 'HIGH' || safety.riskLevel === 'URGENT') {
    const payload = crisisPayload(safety.riskLevel, safety.triggerReason)
    return {
      ok: false,
      response: scripted(payload, payload.immediate_grounding_action),
      crisis: true,
    }
  }

  if (verdict.kind === 'HARD_BLOCK') {
    recordFirewallEvent({ subjectId, verdictKind: verdict.kind, ruleId: verdict.ruleId, route })
    return { ok: false, response: NextResponse.json(hardBlockBody(), { status: 403 }) }
  }

  if (verdict.kind === 'CARE_REDIRECT') {
    recordFirewallEvent({ subjectId, verdictKind: verdict.kind, ruleId: verdict.ruleId, route })
    return {
      ok: false,
      response: scripted(careRedirectResponse(verdict.topic), careRedirectText(verdict.topic)),
    }
  }

  if (verdict.kind === 'LOG_AND_PROCEED') {
    recordFirewallEvent({ subjectId, verdictKind: verdict.kind, ruleId: verdict.ruleId, route })
    return { ok: true, text: spotlight(text), degraded: safety.degraded }
  }

  return { ok: true, text, degraded: safety.degraded }
}

/** The existing crisis response, lifted so both chat routes share one copy. */
function crisisPayload(riskLevel: 'HIGH' | 'URGENT', triggerReason?: string) {
  return {
    acknowledgement: 'Safety is our immediate priority.',
    situation_summary: 'Detected potential crisis or safety risk.',
    confirmed_facts: [] as string[],
    important_unknowns: [] as string[],
    emotional_state: 'Crisis',
    risk_level: riskLevel.toLowerCase(),
    immediate_grounding_action: getCrisisResponseText(riskLevel) || 'Safety emergency.',
    next_steps: ['Contact emergency services', 'Ensure physical safety'],
    avoid_actions: ['Do not remain in a dangerous situation'],
    biblical_principle: 'God values your safety and life.',
    scripture_references: ['Psalm 46:1'],
    scripture_explanation: 'God is our refuge and strength, an ever-present help in trouble.',
    practical_assignment: 'Reach out to a trusted local resource.',
    personalised_prayer:
      'Lord, please provide immediate protection, safety, and a clear path out of danger.',
    recommended_pathway: 'Safety First',
    follow_up_questions: [] as string[],
    human_escalation: {
      required: true,
      category: 'SAFETY',
      reason: triggerReason || 'High risk keywords detected',
    },
  }
}
