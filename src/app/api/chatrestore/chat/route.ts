import { openai } from '@ai-sdk/openai';
import { streamObject } from 'ai';
import { guardChatRequest } from '@/lib/chat-guard';
import { chatGateStatus } from '@/lib/ai-gate';
import { detectHelpSeeking } from '@/lib/safety/matcher';
import { lockConversationForSafety } from '@/lib/panic';
import { buildBiblicalContextBlock } from '@/lib/biblical';
import { activeChurchIdsForSubject } from '@/lib/church/membership';
import { searchSermons } from '@/lib/sermons/search';
import { buildSermonGrounding } from '@/lib/sermons/grounding';
import { openAiAdapter } from '@/lib/sermons/ai';
import { buildAllowlist } from '@/lib/scripture/allowlist';
import { lookupVerses } from '@/lib/scripture/corpus';
import { verifyResponse, sanitiseResponse } from '@/lib/scripture/verify';
import { parseCitations } from '@/lib/scripture/citations';
import { covenantResponseSchemaFor } from '@/lib/covenant-response-schema';
import { recordFirewallEvent } from '@/lib/firewall-events';
import { prisma } from '@/lib/prisma';
import type { AiContextClass } from '@prisma/client';
import { NextResponse } from 'next/server';

/**
 * Injected when the safety classifier could not judge an ambiguous message.
 *
 * The fallback contract is "answer normally, surface support, tell a human".
 * The SafetyEvent covers the third part; this covers the second, so a
 * provider outage cannot quietly turn a possible disclosure into an ordinary
 * reply with nothing attached.
 */
/**
 * Injected when someone asks, in substance, for a human.
 *
 * The model makes the offer in its own voice; the client turns it into a
 * button. Asking the model to *offer* rather than to list names keeps the
 * marketplace selection on the server, where the rotation rules live.
 */
const HELP_SEEKING_INSTRUCTION = `
COUNSELLOR OFFER: this person is asking for human help. Answer their question
warmly first, then offer to connect them with a counsellor from the MyVow
marketplace -- something like "Would you like me to find someone who cares?".
Do not name or invent any counsellor. Set recommend_counselors to true.`;

const DEGRADED_SAFETY_INSTRUCTION = `
IMPORTANT SAFETY CONTEXT: this message contains wording that may indicate
danger, and the safety classifier was unavailable to judge it. Answer the
user's question normally and warmly, and then gently include support options:
988 (Suicide & Crisis Lifeline) and 1-800-799-7233 (National Domestic Violence
Hotline). Set human_escalation.required to true with category "unverified
safety signal". Do not alarm the user or refuse to answer.`;
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { maybeAutoGeneratePlan } from '@/lib/covenant-plan';
import { recordChatExchange } from '@/lib/gamification';
import {
  defaultContextClassFor,
  permitsClinicalArtifacts,
  sealMessage,
} from '@/lib/ai-chat-crypto';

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
      ? await prisma.user.findUnique({
          where: { email: sessionEmail },
          select: { id: true, role: true, subjectId: true },
        })
      : null;
    const userId: string | null = sessionUser?.id ?? null;

    // Ahead of everything else: an unauthenticated or un-consented request must
    // never reach the model, the safety pipeline, or a case profile.
    const gate = await chatGateStatus(sessionUser?.subjectId ?? null);
    if (!gate.ok) {
      return NextResponse.json(
        {
          error:
            gate.code === 'AUTH_REQUIRED'
              ? 'Please sign in to use the companion.'
              : 'Please read and accept the companion disclosure before your first conversation.',
          code: gate.code,
        },
        { status: gate.status }
      );
    }

    // Restates the gate's guarantee as a type narrowing. There is no 'guest'
    // fallback any more: every safety event carries a real, attributable
    // subject instead of collapsing every signed-out person into one bucket.
    if (!userId) {
      return NextResponse.json({ error: 'Please sign in to use the companion.', code: 'AUTH_REQUIRED' }, { status: 401 });
    }

    // Threads are optional — the unauthenticated marketing chat has none — but
    // when one is supplied it has to belong to the caller.
    //
    // The thread also decides what this exchange *is*. Members, coaches, staff,
    // admins and ambassadors all use this endpoint, and only a personal-support
    // thread may leave a clinical trace. Without a thread we fall back to the
    // capacity implied by the caller's role rather than assuming personal
    // support, so a coach or admin poking at the assistant does not acquire a
    // marriage case file as a side effect.
    let threadId: string | null = null;
    let contextClass: AiContextClass = sessionUser
      ? defaultContextClassFor(sessionUser.role)
      : 'PERSONAL_SUPPORT';

    if (conversationId && userId) {
      const owned = await prisma.aiConversation.findFirst({
        where: { id: conversationId, userId },
        select: { id: true, title: true, contextClass: true },
      });
      if (owned) {
        threadId = owned.id;
        contextClass = owned.contextClass;
        await prisma.aiChatMessage.create({
          data: {
            conversationId: owned.id,
            role: 'user',
            ...sealMessage(messageContentForStore(messages)),
          },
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

    // Whether this exchange may produce a clinical artifact: a case profile,
    // extracted assessment facts, or a restoration plan.
    const clinical = permitsClinicalArtifacts(contextClass);

    // Get the latest user message
    const latestMessage = messages[messages.length - 1];
    const messageContent = latestMessage.content;

    // Read the case profile only in a personal-support exchange, and never
    // create one implicitly. A clinical record now starts from an explicit,
    // consented action (see /api/chatrestore/profile), because a health record
    // that opens itself the first time someone types is one nobody agreed to —
    // and for a coach or staff member it would be built out of a third party's
    // facts attributed to them.
    let profile = null;
    if (userId && clinical) {
      profile = await prisma.covenantCaseProfile.findUnique({
        where: { userId },
      });
    }
    const existingAssessmentData = profile?.assessmentData || {};
    const pathwayDay = profile?.pathwayDay || 1;

    // Check Limits (Phase 4)
    // Past the gate above, userId is always present: chat is authenticated-only.
    let upgradeRequired = false;
    {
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

    // Step 1: Pre-flight — rate limit, length, safety, then the firewall.
    // Safety runs inside the guard, before firewall screening, so a crisis
    // message can never be swallowed by a legal redirect.
    //
    // The case reference comes from the caller's own profile, not the request
    // body, so a safety event can never be filed against someone else's case.
    const guard = await guardChatRequest({
      text: messageContent,
      route: 'chatrestore/chat',
      responseFormat: 'structured',
      subjectId: sessionUser?.subjectId ?? null,
      safetyUserId: userId,
      caseId: profile?.id,
      clientIp: req.headers.get('x-forwarded-for'),
    });
    if (!guard.ok) {
      // The server half of the freeze the disclosure promises. Without it the
      // lock would live only in client state and a page reload would clear it.
      if (guard.crisis) await lockConversationForSafety(userId, threadId ?? undefined);
      return guard.response;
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

    // Step 3: Biblical Context. Sources are collected as they are injected, so
    // the allowlist can only ever contain what the model was actually shown.
    const allowlistSources: Array<{ reference?: string | null; body?: string | null }> = [];

    const biblical = await buildBiblicalContextBlock(category);
    const biblicalContext = biblical.prompt;
    allowlistSources.push(biblical.source);

    // Step 3b: Sermon grounding, from this member's OWN church only.
    //
    // Deliberately placed after guardChatRequest: retrieval must never run
    // ahead of the safety and firewall perimeter, or a crisis message could
    // be answered from a sermon before it is recognised as a crisis.
    //
    // Wrapped entirely, because this is an enhancement and nothing more. A
    // member in distress must still get an answer if embedding fails, the
    // corpus is empty, or they belong to no church.
    let sermonGrounding: string | null = null;
    try {
      if (sessionUser?.subjectId) {
        const churchIds = await activeChurchIdsForSubject(sessionUser.subjectId);
        if (churchIds.length > 0) {
          const [queryEmbedding] = await openAiAdapter.embed([messageContent]);
          const hits = await searchSermons({ churchId: churchIds[0], queryEmbedding });
          sermonGrounding = buildSermonGrounding(hits);
          for (const hit of hits) allowlistSources.push({ body: hit.content });
        }
      }
    } catch (err) {
      console.error('[chat] sermon grounding unavailable', err);
    }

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
        allowlistSources.push({ reference: module.reference, body: module.content });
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

    // The scripture guardrail. Narrowing the schema is what actually prevents
    // a fabricated citation: the route streams partial JSON to the browser, so
    // a check that only ran at onFinish would be detecting text the user has
    // already read.
    const scriptureAllowlist = buildAllowlist(allowlistSources);

    // Step 4: Stream the validated object
    const result = await streamObject({
      model: openai('gpt-4o'),
      schema: covenantResponseSchemaFor(scriptureAllowlist),
      messages: [
        {
          role: 'system',
          content: `You are ChatRestore, a 24/7 AI-powered Christian marriage restoration guidance platform.
Your audience is a Christian wife experiencing marital distress.
Provide compassionate, biblically grounded, and practically wise guidance.
Do not speak for God, and do not guarantee restoration if the husband is unwilling.

${modeInstruction}

${sermonGrounding ?? ''}

CURRENT ASSESSMENT MEMORY:
You are tracking 18 specific fields. Here is the current known state of this user's situation:
${JSON.stringify(existingAssessmentData, null, 2)}

INSTRUCTIONS FOR EXTRACTED FACTS:
If the user's latest message provides NEW or UPDATED information for any of the 18 fields, output an updated 'extracted_facts' object with the new value, confidence score, and the exact quote as sourceMessage. For fields that haven't changed, you do not need to repeat them unless you are increasing the confidence score.

${pathwayContext}

${biblicalContext}
${guard.degraded ? DEGRADED_SAFETY_INSTRUCTION : ''}
${detectHelpSeeking(messageContent) ? HELP_SEEKING_INSTRUCTION : ''}`
        },
        // All but the newest turn verbatim; the newest carries the guard's
        // spotlight wrapper when one was applied.
        ...messages.slice(0, -1),
        { ...messages[messages.length - 1], content: guard.text },
      ],
      temperature: 0.7,
      onFinish: async ({ object }) => {
        // Scripture integrity. The narrowed schema has already prevented an
        // off-allowlist value in scripture_references; this catches an inline
        // citation in a free-text field, which the enum cannot see.
        //
        // The stream is already gone, so this cannot un-show anything. What it
        // does is keep the fabrication out of the stored record, so history,
        // exports and any later human review never carry it -- and file an
        // event, so how often this happens is a measured number rather than a
        // guess.
        let persisted = object as Record<string, unknown> | undefined;
        if (object) {
          try {
            const cited = parseCitations(
              [
                (object as Record<string, unknown>).scripture_explanation,
                (object as Record<string, unknown>).biblical_principle,
                (object as Record<string, unknown>).personalised_prayer,
                (object as Record<string, unknown>).practical_assignment,
                ...(((object as Record<string, unknown>).scripture_references as string[]) ?? []),
              ]
                .filter((v) => typeof v === 'string')
                .join('\n')
            );
            const verses = await lookupVerses(cited);
            const verdict = verifyResponse({
              response: object as Record<string, unknown>,
              allowlist: scriptureAllowlist,
              verses,
            });
            if (!verdict.ok) {
              for (const v of verdict.violations) {
                recordFirewallEvent({
                  subjectId: sessionUser?.subjectId ?? null,
                  verdictKind: 'scripture_integrity',
                  ruleId: `scripture.${v.kind}`,
                  route: 'chatrestore/chat',
                });
              }
              persisted = sanitiseResponse(object as Record<string, unknown>, verdict.violations);
            }
          } catch (err) {
            // Never let verification break the turn. A failure here means we
            // could not check, not that the content is bad.
            console.error('[chat] scripture verification unavailable', err);
          }
        }

        // Persist the assistant turn against the thread, if there is one.
        if (threadId && persisted) {
          try {
            await prisma.aiChatMessage.create({
              data: {
                conversationId: threadId,
                role: 'assistant',
                ...sealMessage(
                  (persisted as { acknowledgement?: string }).acknowledgement ?? '',
                  persisted as object
                ),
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
        // Save the resulting facts and analysis back to the CovenantCaseProfile.
        // Gated on `clinical` and on the profile already existing: a provider
        // workbench or business thread must never mine assessment facts into
        // anyone's health record, and a personal thread must not open one that
        // was never consented to.
        if (userId && clinical && profile && object?.extracted_facts) {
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

          } catch (e) {
            console.error("Failed to update case profile", e);
          }
        }

        // Gamification: XP + streak + first-message badge. Fire-and-forget.
        //
        // Lifted out of the case-profile write above, which used to be the only
        // path to it. Now that a profile is no longer created implicitly, a
        // member without one would otherwise stop earning XP. Restricted to
        // personal support: streak rewards belong to someone working on their
        // own marriage, not to a coach doing case work or staff drafting copy.
        if (userId && clinical) {
          recordChatExchange(userId).catch((err) =>
            console.error('[chat->gamification] failed', err)
          );
        }
      }
    });

    return result.toTextStreamResponse();

  } catch (error) {
    console.error("Chat API error:", error);
    return NextResponse.json({ error: "Failed to process chat" }, { status: 500 });
  }
}
