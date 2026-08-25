import OpenAI from 'openai'
import { processMessageSafety, getCrisisResponseText } from './safety'
import { buildBiblicalPromptInjection } from './biblical'
import { PrismaClient } from '@prisma/client'

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
})
const prisma = new PrismaClient()

export interface CovenantResponse {
  acknowledgement: string
  situation_summary: string
  confirmed_facts: string[]
  important_unknowns: string[]
  emotional_state: string
  risk_level: 'low' | 'moderate' | 'high' | 'urgent'
  immediate_grounding_action: string
  next_steps: string[]
  avoid_actions: string[]
  biblical_principle: string
  scripture_references: string[]
  scripture_explanation: string
  practical_assignment: string
  personalised_prayer: string
  recommended_pathway: string
  follow_up_questions: string[]
  human_escalation: {
    required: boolean
    category: string | null
    reason: string | null
  }
}

export async function orchestrateChat(
  userId: string,
  message: string,
  caseId?: string,
  history: { role: 'user' | 'assistant'; content: string }[] = []
): Promise<CovenantResponse> {
  // Step 1: Safety Classification (Rules over AI)
  const safetyResult = await processMessageSafety(userId, message, caseId)
  
  if (safetyResult.riskLevel === 'HIGH' || safetyResult.riskLevel === 'URGENT') {
    const crisisText = getCrisisResponseText(safetyResult.riskLevel)
    return {
      acknowledgement: "Safety is our immediate priority.",
      situation_summary: "Detected potential crisis or safety risk.",
      confirmed_facts: [],
      important_unknowns: [],
      emotional_state: "Crisis",
      // safety.ts emits uppercase risk levels; the response schema uses lowercase.
      risk_level: safetyResult.riskLevel.toLowerCase() as 'low' | 'moderate' | 'high' | 'urgent',
      immediate_grounding_action: crisisText || "Please seek immediate professional help or contact emergency services.",
      next_steps: ["Contact emergency services", "Ensure physical safety"],
      avoid_actions: ["Do not remain in a dangerous situation"],
      biblical_principle: "God values your safety and life.",
      scripture_references: ["Psalm 46:1"],
      scripture_explanation: "God is our refuge and strength, an ever-present help in trouble.",
      practical_assignment: "Reach out to a trusted local resource.",
      personalised_prayer: "Lord, please provide immediate protection, safety, and a clear path out of danger.",
      recommended_pathway: "Safety First",
      follow_up_questions: [],
      human_escalation: {
        required: true,
        category: "SAFETY",
        reason: safetyResult.triggerReason || "High risk keywords detected"
      }
    }
  }

  // Step 2: Determine broad category for biblical retrieval (simple heuristic or pre-classification)
  let category = "General Crisis"
  if (message.toLowerCase().includes('cheat') || message.toLowerCase().includes('affair') || message.toLowerCase().includes('another woman')) {
    category = "Betrayal"
  } else if (message.toLowerCase().includes('divorce') || message.toLowerCase().includes('separat')) {
    category = "Separation"
  } else if (message.toLowerCase().includes('withdraw') || message.toLowerCase().includes('ignore')) {
    category = "Withdrawal"
  }

  // Step 3: Retrieve Biblical Context
  const biblicalContext = await buildBiblicalPromptInjection(category)

  // Step 4: System Prompt Construction
  const systemPrompt = `You are MyVow AI, a 24/7 AI-powered Christian marriage restoration guidance platform.
Your audience is a Christian wife experiencing marital distress.
Provide compassionate, biblically grounded, and practically wise guidance.
Do not speak for God, and do not guarantee restoration if the husband is unwilling.
Your response MUST be in strictly valid JSON matching this structure:
{
  "acknowledgement": "string",
  "situation_summary": "string",
  "confirmed_facts": ["string"],
  "important_unknowns": ["string"],
  "emotional_state": "string",
  "risk_level": "low | moderate | high | urgent",
  "immediate_grounding_action": "string",
  "next_steps": ["string"],
  "avoid_actions": ["string"],
  "biblical_principle": "string",
  "scripture_references": ["string"],
  "scripture_explanation": "string",
  "practical_assignment": "string",
  "personalised_prayer": "string",
  "recommended_pathway": "string",
  "follow_up_questions": ["string"],
  "human_escalation": {
    "required": boolean,
    "category": "string or null",
    "reason": "string or null"
  }
}

${biblicalContext}
`

  // Step 5: Call OpenAI
  const messages = [
    { role: 'system' as const, content: systemPrompt },
    ...history.map(h => ({ role: h.role, content: h.content })),
    { role: 'user' as const, content: message }
  ]

  try {
    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      messages,
      temperature: 0.7,
      response_format: { type: 'json_object' }
    })

    const responseText = completion.choices[0].message.content
    if (!responseText) throw new Error("Empty response from OpenAI")

    const parsedResponse = JSON.parse(responseText) as CovenantResponse
    return parsedResponse
  } catch (error) {
    console.error("Orchestrator error:", error)
    throw new Error("Failed to process the marriage guidance request.")
  }
}
