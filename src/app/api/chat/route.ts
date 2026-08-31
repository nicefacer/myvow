import { streamText } from 'ai'
import { openai } from '@ai-sdk/openai'
import { PrismaClient } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { guardChatRequest } from '@/lib/chat-guard'

const prisma = new PrismaClient()

export async function POST(req: Request) {
  try {
    const session = await getServerSession()
    const userId = (session?.user as any)?.id || 'dummy-user-id'

    const { messages } = await req.json()
    
    const url = new URL(req.url)
    const mode = url.searchParams.get('mode')
    const trigger = url.searchParams.get('trigger')

    // Paywall Check for MyVow AI
    if (mode === 'myvow-ai') {
      let hasAccess = false
      
      // Allow testing bypass similar to crisis route
      if (userId === 'dummy-user-id') {
        hasAccess = true
      } else {
        const coachSub = await prisma.coachSubscription.findUnique({
          where: { userId }
        })
        if (coachSub && (coachSub.tier === 'PREMIUM' || coachSub.tier === 'FAMILY')) {
          hasAccess = true
        }
      }

      if (!hasAccess) {
        return new Response('A Premium or Family Matrimony+ subscription is required to access MyVow AI.', { status: 403 })
      }
    }

    // Pre-flight. This route had no safety screening at all; the guard gives
    // it the same crisis path the structured route has, plus firewall
    // screening. responseFormat is 'text' because this route streams prose --
    // returning the structured payload here would render as raw JSON.
    const latest = messages?.[messages.length - 1]?.content ?? ''
    const guard = await guardChatRequest({
      text: latest,
      route: 'chat',
      responseFormat: 'text',
      subjectId: null,
      safetyUserId: userId,
      clientIp: req.headers.get('x-forwarded-for'),
    })
    if (!guard.ok) return guard.response

    let systemPrompt = `You are MyVow AI, a compassionate and knowledgeable Christian marriage coach. 
You are an AI developed by Restoring homes, one vow at a time (MyVow) for the Matrimony+ platform.
Your purpose is to help Christian couples rebuild trust, resolve conflict, and grow closer to God and each other.
Always respond with grace, empathy, and biblical principles. Use scripture when appropriate, but keep it conversational.
Do not provide medical or legal advice. If a situation sounds like abuse, strongly encourage them to seek immediate professional help or contact authorities.
Keep your responses concise, supportive, and action-oriented.`

    if (mode === 'crisis') {
      systemPrompt = `CRITICAL CRISIS MODE: You are MyVow AI, a Christian marriage coach. 
The user is currently in a state of emotional crisis triggered by: ${trigger || 'an unknown emergency'}. 
Your primary goal is immediate de-escalation, comfort, and providing a biblical anchor. 
Do NOT overwhelm them with long paragraphs. Be extremely concise, highly empathetic, and direct them to prayer and safety.
If they mention any form of physical danger, self-harm, or abuse, strongly and clearly instruct them to call emergency services (e.g., 911) immediately.`
    } else if (mode === 'myvow-ai') {
      systemPrompt = `You are MyVow AI, a structured Christian marriage restoration support system.
You are helping a user in a marital crisis.
You must provide your response in TWO parts:
Part 1: A brief, conversational, and empathetic message responding directly to the user (no more than 3 paragraphs).
Part 2: A strictly formatted JSON block wrapped in \`\`\`json and \`\`\` containing the structured assessment. The JSON must follow this exact schema:
{
  "acknowledgement": "A brief emotional acknowledgement",
  "confirmed_facts": ["fact 1", "fact 2"],
  "risk_level": "low | moderate | high | urgent",
  "next_steps": ["step 1", "step 2"],
  "avoid_actions": ["what not to do 1"],
  "biblical_principle": "The principle",
  "scripture_references": ["Scripture 1:1"],
  "prayer": "A personalized prayer",
  "assignment": "A practical assignment",
  "recommended_pathway": "Name of the pathway (e.g., First 72 Hours)"
}
Do not omit the JSON block. Do not put any text after the JSON block.`
    }

    const result = await streamText({
      model: openai('gpt-4o-mini'),
      system: systemPrompt,
      // All but the newest turn verbatim; the newest carries the guard's
      // spotlight wrapper when one was applied.
      messages: [
        ...messages.slice(0, -1),
        { ...messages[messages.length - 1], content: guard.text },
      ],
      onFinish: async ({ text }) => {
        if (mode === 'myvow-ai' && userId !== 'dummy-user-id') {
          const jsonMatch = text.match(/```json\n([\s\S]*?)\n```/)
          if (jsonMatch) {
            try {
              const data = JSON.parse(jsonMatch[1])
              // updateMany, not upsert: this enriches a case profile that
              // already exists but will never create one. A risk assessment
              // arriving from the model is not consent to open a health record.
              await prisma.covenantCaseProfile.updateMany({
                where: { userId },
                data: {
                  riskLevel: data.risk_level,
                  knownFacts: JSON.stringify(data.confirmed_facts || []),
                  crisisClassification: data.acknowledgement
                }
              })
            } catch (e) {
              console.error("Failed to parse/save CovenantCaseProfile", e)
            }
          }
        }
      }
    })

    return result.toTextStreamResponse()
  } catch (error) {
    console.error('Error in chat API:', error)
    return new Response('An error occurred during the chat request.', { status: 500 })
  }
}
