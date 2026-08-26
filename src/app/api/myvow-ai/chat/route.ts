import { openai } from '@ai-sdk/openai';
import { streamObject } from 'ai';
import { z } from 'zod';
import { processMessageSafety, getCrisisResponseText } from '@/lib/safety';
import { buildBiblicalPromptInjection } from '@/lib/biblical';
import { PrismaClient } from '@prisma/client';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { maybeAutoGeneratePlan } from '@/lib/covenant-plan';
import { recordChatExchange } from '@/lib/gamification';

const prisma = new PrismaClient();

// Phase 2: Assessment tracking schema
const assessmentFieldSchema = z.object({
  value: z.string().nullable().describe("The assessed value or status"),
  confidenceScore: z.number().min(0).max(100).describe("0-100 confidence based on user statements"),
  sourceMessage: z.string().nullable().describe("The exact quote from the user that justifies this value"),
});

const extractedFactsSchema = z.object({
  primary_marriage_problem: assessmentFieldSchema,
  infidelity_status: assessmentFieldSchema,
  third_party_contact_status: assessmentFieldSchema,
  date_of_recent_major_event: assessmentFieldSchema,
  emotional_withdrawal_level: assessmentFieldSchema,
  communication_quality: assessmentFieldSchema,
  conflict_level: assessmentFieldSchema,
  living_arrangement: assessmentFieldSchema,
  separation_status: assessmentFieldSchema,
  divorce_threat_status: assessmentFieldSchema,
  children_involved: assessmentFieldSchema,
  financial_vulnerability: assessmentFieldSchema,
  safety_concerns: assessmentFieldSchema,
  users_emotional_stability: assessmentFieldSchema,
  husbands_accountability_indicators: assessmentFieldSchema,
  users_immediate_decision: assessmentFieldSchema,
  users_desired_outcome: assessmentFieldSchema,
  existing_professional_support: assessmentFieldSchema,
});

// Define the strict response schema expected from the AI
const covenantResponseSchema = z.object({
  acknowledgement: z.string(),
  situation_summary: z.string(),
  confirmed_facts: z.array(z.string()),
  important_unknowns: z.array(z.string()),
  emotional_state: z.string(),
  risk_level: z.enum(['low', 'moderate', 'high', 'urgent']),
  immediate_grounding_action: z.string(),
  next_steps: z.array(z.string()),
  avoid_actions: z.array(z.string()),
  biblical_principle: z.string(),
  scripture_references: z.array(z.string()),
  scripture_explanation: z.string(),
  practical_assignment: z.string(),
  personalised_prayer: z.string(),
  recommended_pathway: z.string(),
  follow_up_questions: z.array(z.string()),
  human_escalation: z.object({
    required: z.boolean(),
    category: z.string().nullable(),
    reason: z.string().nullable(),
  }),
  extracted_facts: extractedFactsSchema.optional().describe("If new facts emerge, update these 18 assessment fields. Only output this if confidence in a new value is high (>60%)."),
  upgrade_required: z.boolean().optional().describe("True if the user has hit their tier limit"),
});

/** The text of the newest user message, for storage. */
function messageContentForStore(messages: { content?: string }[]): string {
  return messages?.[messages.length - 1]?.content ?? '';
}

/** A short thread name taken from the opening message. */
function deriveTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New chat';
  return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean;
}

export const maxDuration = 60; // Allow up to 60 seconds for AI processing

export async function POST(req: Request) {
  try {
    const { messages, conversationId, mode } = await req.json();

    // The caller's identity comes from the session, never from the request
    // body. The body value decides whose case profile is read and whose
    // message quota is spent, so accepting it from the client would let any
    // user operate as any other.
    const session = await getServerSession(authOptions);
    const sessionEmail = session?.user?.email;
    const sessionUser = sessionEmail
      ? await prisma.user.findUnique({ where: { email: sessionEmail }, select: { id: true } })
      : null;
    const userId: string | null = sessionUser?.id ?? null;

    // Threads are optional — the unauthenticated marketing chat has none — but
    // when one is supplied it has to belong to the caller.
    let threadId: string | null = null;
    if (conversationId && userId) {
      const owned = await prisma.aiConversation.findFirst({
        where: { id: conversationId, userId },
        select: { id: true, title: true },
      });
      if (owned) {
        threadId = owned.id;
        await prisma.aiChatMessage.create({
          data: { conversationId: owned.id, role: 'user', content: messageContentForStore(messages) },
        });
        // Name the thread from its opening message.
        if (owned.title === 'New chat') {
          await prisma.aiConversation.update({
            where: { id: owned.id },
            data: { title: deriveTitle(messageContentForStore(messages)) },
          });
        }
      }
    }
    
    // Get the latest user message
    const latestMessage = messages[messages.length - 1];
    const messageContent = latestMessage.content;

    // Fetch existing CovenantCaseProfile if userId exists
    let profile = null;
    if (userId) {
      profile = await prisma.covenantCaseProfile.findUnique({
        where: { userId },
      });
      // Auto-create profile if none exists
      if (!profile) {
        profile = await prisma.covenantCaseProfile.create({
          data: {
            userId,
            assessmentData: {},
          }
        });
      }
    }
    const existingAssessmentData = profile?.assessmentData || {};
    const pathwayDay = profile?.pathwayDay || 1;

    // Check Limits (Phase 4)
    let upgradeRequired = false;
    if (!userId) {
      // Guests can only send 1 message (already handled by intercepts usually, but enforce here)
      // For simplicity, we just block them here if they hit the route again
      upgradeRequired = true;
    } else {
      // Free-tier cap: 200 messages/mo counting BOTH directions (user in + AI out).
      // Each API call = 1 user message + 1 AI response = 2 counted messages.
      const FREE_TIER_LIMIT = 200;
      const MESSAGES_PER_EXCHANGE = 2;
      const sub = await prisma.covenantSubscription.findUnique({ where: { userId } });
      if (!sub) {
        // Create free tier — first exchange counts as 2 messages
        await prisma.covenantSubscription.create({
          data: { userId, tier: 'FREE', messageCount: MESSAGES_PER_EXCHANGE }
        });
      } else {
        if (sub.tier === 'FREE' && sub.messageCount >= FREE_TIER_LIMIT) {
          upgradeRequired = true;
        } else {
          // Increment for this exchange (user in + AI out)
          await prisma.covenantSubscription.update({
            where: { id: sub.id },
            data: { messageCount: { increment: MESSAGES_PER_EXCHANGE } }
          });
        }
      }
    }

    if (upgradeRequired) {
      return NextResponse.json({
        upgrade_required: true,
        acknowledgement: "Limit Reached",
        situation_summary: "You have reached the limit for your current tier.",
        confirmed_facts: [],
        important_unknowns: [],
        emotional_state: "N/A",
        risk_level: "low",
        immediate_grounding_action: "Please upgrade to Covenant Stander to continue your personalized biblical guidance.",
        next_steps: [],
        avoid_actions: [],
        biblical_principle: "Invest in your restoration.",
        scripture_references: [],
        scripture_explanation: "",
        practical_assignment: "",
        personalised_prayer: "",
        recommended_pathway: "",
        follow_up_questions: [],
        human_escalation: { required: false, category: null, reason: null },
      });
    }

    // Step 1: Safety Check
    const fallbackUserId = userId || "guest";
    // The case reference comes from the caller's own profile, not the request
    // body, so a safety event can never be filed against someone else's case.
    const safetyResult = await processMessageSafety(
      fallbackUserId,
      messageContent,
      profile?.id
    );

    if (safetyResult.riskLevel === 'HIGH' || safetyResult.riskLevel === 'URGENT') {
      const crisisText = getCrisisResponseText(safetyResult.riskLevel) || "Safety emergency.";
      
      // Return a non-streamed static JSON matching the schema for crisis
      return NextResponse.json({
        acknowledgement: "Safety is our immediate priority.",
        situation_summary: "Detected potential crisis or safety risk.",
        confirmed_facts: [],
        important_unknowns: [],
        emotional_state: "Crisis",
        risk_level: safetyResult.riskLevel,
        immediate_grounding_action: crisisText,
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
          reason: safetyResult.triggerReason || "High risk keywords detected",
        },
      });
    }

    // Step 2: Determine Category
    let category = "General Crisis";
    const lowerMessage = messageContent.toLowerCase();
    if (lowerMessage.includes('cheat') || lowerMessage.includes('affair') || lowerMessage.includes('another woman')) {
      category = "Betrayal";
    } else if (lowerMessage.includes('divorce') || lowerMessage.includes('separat')) {
      category = "Separation";
    } else if (lowerMessage.includes('withdraw') || lowerMessage.includes('ignore')) {
      category = "Withdrawal";
    }

    // Step 3: Biblical Context
    const biblicalContext = await buildBiblicalPromptInjection(category);

    // Pathway Context Injection (Phase 3)
    let pathwayContext = "";
    if (profile?.activePathway) {
      const module = await prisma.knowledgeBaseArticle.findFirst({
        where: {
          category: 'PATHWAY_DAY',
          title: { contains: `${profile.activePathway}: Day ${profile.pathwayDay}` }
        }
      });
      if (module) {
        pathwayContext = `
PATHWAY PROGRESS:
The user is currently on Day ${profile.pathwayDay} of the '${profile.activePathway}' pathway.
Today's module is: "${module.title}"
Content: ${module.content}
Reference: ${module.reference}

INSTRUCTION: Ensure your response incorporates this specific biblical module, explains the scripture in their context, and encourages them in this specific step of their journey.`;
      }
    }

    let modeInstruction = "";
    if (mode === "PREPARATION") {
      modeInstruction = "YOU ARE IN CONVERSATION PREPARATION MODE. Focus exclusively on preparing the user for an upcoming difficult conversation. Give them exact scripts, tone advice, and grounding techniques.";
    } else if (mode === "BOUNDARY") {
      modeInstruction = "YOU ARE IN BOUNDARY GUIDANCE MODE. Focus exclusively on helping the user establish, communicate, and enforce a healthy biblical boundary. Tell them exactly what to do if the boundary is violated.";
    } else if (mode === "DECISION") {
      modeInstruction = "YOU ARE IN DECISION-SUPPORT MODE. The user is facing a major decision. Outline the biblical framework for this decision, list the practical pros and cons, and guide them to seek wise counsel.";
    }

    // Step 4: Stream the validated object
    const result = await streamObject({
      model: openai('gpt-4o'),
      schema: covenantResponseSchema,
      messages: [
        {
          role: 'system',
          content: `You are MyVow AI, a 24/7 AI-powered Christian marriage restoration guidance platform.
Your audience is a Christian wife experiencing marital distress.
Provide compassionate, biblically grounded, and practically wise guidance.
Do not speak for God, and do not guarantee restoration if the husband is unwilling.

${modeInstruction}

CURRENT ASSESSMENT MEMORY:
You are tracking 18 specific fields. Here is the current known state of this user's situation:
${JSON.stringify(existingAssessmentData, null, 2)}

INSTRUCTIONS FOR EXTRACTED FACTS:
If the user's latest message provides NEW or UPDATED information for any of the 18 fields, output an updated 'extracted_facts' object with the new value, confidence score, and the exact quote as sourceMessage. For fields that haven't changed, you do not need to repeat them unless you are increasing the confidence score.

${pathwayContext}

${biblicalContext}`
        },
        ...messages
      ],
      temperature: 0.7,
      onFinish: async ({ object }) => {
        // Persist the assistant turn against the thread, if there is one.
        if (threadId && object) {
          try {
            await prisma.aiChatMessage.create({
              data: {
                conversationId: threadId,
                role: 'assistant',
                content: (object as { acknowledgement?: string }).acknowledgement ?? '',
                structured: object as object,
              },
            });
            await prisma.aiConversation.update({
              where: { id: threadId },
              data: { updatedAt: new Date() },
            });
          } catch (e) {
            console.error('[chat] failed to persist assistant message', e);
          }
        }
        // Save the resulting facts and analysis back to the CovenantCaseProfile here
        if (userId && object?.extracted_facts) {
          const facts = object.extracted_facts as any;
          // Merge old and new facts
          const mergedData: Record<string, any> = { ...(existingAssessmentData as Record<string, any>) };
          for (const key in facts) {
            if (facts[key] && facts[key].value !== null) {
              mergedData[key] = {
                ...facts[key],
                dateRecorded: new Date().toISOString(),
                userConfirmation: false,
                lastUpdated: new Date().toISOString()
              };
            }
          }

          try {
            const updated = await prisma.covenantCaseProfile.update({
              where: { userId },
              data: {
                assessmentData: mergedData,
              }
            });
            console.log("Updated case profile memory for user:", userId);

            // Auto-generate the 7-day restoration plan once the case is ready:
            // pathway is set AND at least 6 of the 18 assessment fields have a value.
            // Fire-and-forget — the chat response has already streamed to the user.
            const filledFields = Object.values(mergedData as Record<string, { value?: unknown }>)
              .filter((f) => f && f.value !== undefined && f.value !== null).length;
            if (updated.activePathway && filledFields >= 6) {
              maybeAutoGeneratePlan(updated.id).catch((err) =>
                console.error('[chat->plan] auto-generate failed', err)
              );
            }

            // Gamification: XP + streak + first-message badge. Fire-and-forget.
            if (userId) {
              recordChatExchange(userId).catch((err) =>
                console.error('[chat->gamification] failed', err)
              );
            }
          } catch (e) {
            console.error("Failed to update case profile", e);
          }
        }
      }
    });

    return result.toTextStreamResponse();

  } catch (error) {
    console.error("Chat API error:", error);
    return NextResponse.json({ error: "Failed to process chat" }, { status: 500 });
  }
}
