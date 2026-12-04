import { generateObject } from 'ai';
import { rateLimitIp } from '@/lib/security/client-ip';
import { restoreModel, RESTORE_70B } from '@/lib/ai/together';
import { guardChatRequest } from '@/lib/chat-guard';
import { chatGateStatus } from '@/lib/ai-gate';
import { detectHelpSeeking } from '@/lib/safety/matcher';
import {
  analyzePredictiveEscalation,
  withPredictiveEscalation,
} from '@/lib/safety/predictive-escalation';
import { lockConversationForSafety } from '@/lib/panic';
import { buildBiblicalContextBlock } from '@/lib/biblical';
import { activeChurchIdsForSubject } from '@/lib/church/membership';
import { searchSermons } from '@/lib/sermons/search';
import { ownerForChurch, ownerKindFor } from '@/lib/knowledge/owner';
import { comparisonScope, groupBySource, withSourceScope } from '@/lib/knowledge/comparison';
import { captureEvalQuestion } from '@/lib/knowledge/eval-consent';
import { scriptureContextFor, traditionGuidanceFor } from '@/lib/knowledge/tradition';
import { PLATFORM_SCRIPTURE_CONTEXT } from '@/lib/scripture/context';
import { buildSermonGrounding } from '@/lib/sermons/grounding';
import { comparisonContextForChat } from '@/lib/theology/chat';
import { reachFor } from '@/lib/knowledge/reach';
import { searchKnowledge, type KnowledgeHit } from '@/lib/knowledge/search';
import { buildKnowledgeGrounding, MAX_GROUNDED_PASSAGES } from '@/lib/knowledge/grounding';
import { usedPassages } from '@/lib/knowledge/quoted';
import { recordAttributions } from '@/lib/knowledge/attribution';
import { doctrinalContextFor } from '@/lib/church/doctrinal-profile';
import { sermonAiAdapter } from '@/lib/sermons/ai';
import { buildAllowlist } from '@/lib/scripture/allowlist';
import { filterToCorpus, lookupVerses } from '@/lib/scripture/corpus';
import {
  resolve as resolveScripture,
  buildPromptSection,
  guardTurn,
  resolveMode,
  modeInstruction as sieModeInstruction,
} from '@/lib/sie';
import { covenantResponseSchema, covenantResponseSchemaFor } from '@/lib/covenant-response-schema';
import { recordFirewallEvent } from '@/lib/firewall-events';
import {
  closedConversationTurn,
  findClosedConversation,
  recordClosedConversationRefusal,
} from '@/lib/closed-conversation';
import { prisma } from '@/lib/prisma';
import { prismaElevated } from '@/lib/db-elevated';
// ai_conversations, ai_chat_messages, covenant_case_profiles and
// covenant_subscriptions are Phase-1 RLS tables (Slice 7). This route is
// the core ChatRestore pipeline -- crisis detection, predictive escalation,
// closed-conversation handling, plan auto-generation -- and every read/write
// below is already scoped by an explicit userId/conversationId check in the
// surrounding app code. Threading a single withRls transaction through this
// many interdependent branches (including code paths that must never throw,
// like the assistant-turn persistence in persistAssistantTurn) was assessed
// as too large a change to risk safely in this pass, so the whole route
// stays on the elevated client deliberately -- see the Slice 7 PR
// description for the fuller reasoning and the plan to convert this route
// in a follow-up.
import type { AiContextClass } from '@prisma/client';
import { NextResponse } from 'next/server';
import { SYSTEM_PROMPT_CONFIG, wrapScriptureContext } from '@/lib/ai-prompt-config';
import { applyEscalationCategory } from '@/lib/crisis-lock';
import { recordModelDetectedCrisis } from '@/lib/safety';
import { checkInPromptContext } from '@/lib/weekly-check-in';

/**
 * Injected when predictive escalation detects high sentence velocity,
 * sentiment decay, or punctuation distress indicating marriage crisis.
 */
const PREDICTIVE_ESCALATION_INSTRUCTION = `
PREDICTIVE ESCALATION NOTICE: Linguistic patterns indicate acute distress, severe sentiment decay, or elevated marital breakdown risk. 
Respond with profound empathy, gentle de-escalation, and warmth. You may gently ask, once, whether they would like help finding a verified Christian counselor or coach -- but this is an offer, not a referral. Follow rule 6: set recommend_counselors to true only if they say yes and every handoff detail is known.`;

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
warmly first. Then follow rule 6: set handoff.member_requested to true, and ask
for whichever handoff details are still missing -- what kind of person would
help, what they can afford, whether they would prefer a man or a woman -- one
short question at a time. Do not name or invent any counsellor. Set
recommend_counselors to true only once every detail is known.`;

const DEGRADED_SAFETY_INSTRUCTION = `
IMPORTANT SAFETY CONTEXT: this message contains wording that may indicate
danger, and the safety classifier was unavailable to judge it. Answer the
user's question normally and warmly, and then gently include support options:
988 (Suicide & Crisis Lifeline) and 1-800-799-7233 (National Domestic Violence
Hotline). Set human_escalation.required to true with category "unverified
safety signal". Do not alarm the user or refuse to answer.`;

/**
 * What we send when the model gives us nothing we can check.
 *
 * Deliberately not an error page. Someone mid-crisis gets a real answer and a
 * route to a person, rather than a spinner that ends in nothing.
 */
const UNVERIFIABLE_TURN = {
  acknowledgement: 'I am here with you.',
  situation_summary: 'I could not put together a reliable answer just now.',
  confirmed_facts: [],
  important_unknowns: [],
  emotional_state: 'unknown',
  risk_level: 'low' as const,
  immediate_grounding_action:
    'Take one slow breath. Nothing has to be decided in the next few minutes.',
  next_steps: ['Tell me again in your own words, and I will try once more.'],
  avoid_actions: [],
  biblical_principle: '',
  scripture_references: [],
  scripture_explanation: '',
  practical_assignment: '',
  personalised_prayer: '',
  recommended_pathway: '',
  follow_up_questions: [],
  human_escalation: {
    required: true,
    category: 'technical',
    reason: 'I could not verify my own answer, so I would rather hand you to a person.',
  },
};
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { maybeAutoGeneratePlan } from '@/lib/covenant-plan';
import { recordChatExchange } from '@/lib/gamification';
import {
  defaultContextClassFor,
  permitsClinicalArtifacts,
  sealMessage,
} from '@/lib/ai-chat-crypto';
import { getUserPlan } from '@/lib/plans';
import { checkChatVolume, recordChatUsage } from '@/lib/chatrestore/volume';
import { isSafetyExemptMessage } from '@/lib/chatrestore/safety-exempt';
import { gateCounselorOffer } from '@/lib/chatrestore/handoff';
import { recordAgreements } from '@/lib/chatrestore/agreements';
import { previousConversationContext } from '@/lib/chatrestore/continuity';
import { gatherWebContext } from '@/lib/chatrestore/web-search';

/** The text of the newest user message, for storage. */
function messageContentForStore(messages: { content?: string }[]): string {
  return messages?.[messages.length - 1]?.content ?? '';
}

/** A short thread name taken from the opening message. */
function deriveTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New chat';
  return clean.length > 60 ? `${clean.slice(0, 57)}\u2026` : clean;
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

    // A closed conversation is closed on the server, not only on the screen.
    //
    // Placed before anything is written or read on the member's behalf: the
    // user message is not stored, the quota is not spent, the safety pipeline
    // and the case profile are not touched, and the model is never called. A
    // refusal that ran after any of those would still leave a trace of what
    // the person holding the phone typed, or put the member's case facts into
    // a prompt. See findClosedConversation for why this is member-wide rather
    // than per-thread.
    const closed = await findClosedConversation(
      userId,
      typeof conversationId === 'string' ? conversationId : null
    );
    if (closed) {
      recordClosedConversationRefusal({
        subjectId: sessionUser?.subjectId ?? null,
        closed,
        route: 'chatrestore/chat',
      });
      return NextResponse.json(closedConversationTurn());
    }

    // Threads are optional -- the unauthenticated marketing chat has none -- but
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
      const owned = await prismaElevated.aiConversation.findFirst({
        where: { id: conversationId, userId },
        select: { id: true, title: true, contextClass: true },
      });
      if (owned) {
        threadId = owned.id;
        contextClass = owned.contextClass;
        await prismaElevated.aiChatMessage.create({
          data: {
            conversationId: owned.id,
            role: 'user',
            ...sealMessage(messageContentForStore(messages)),
          },
        });
        // Name the thread from its opening message.
        if (owned.title === 'New chat') {
          await prismaElevated.aiConversation.update({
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
    // that opens itself the first time someone types is one nobody agreed to --
    // and for a coach or staff member it would be built out of a third party's
    // facts attributed to them.
    let profile: Awaited<ReturnType<typeof prismaElevated.covenantCaseProfile.findUnique>> = null;
    if (userId && clinical) {
      profile = await prismaElevated.covenantCaseProfile.findUnique({
        where: { userId },
      });
    }
    const existingAssessmentData = profile?.assessmentData || {};
    const pathwayDay = profile?.pathwayDay || 1;

    // ChatRestore volume: rolling 3h message caps (owner-confirmed 2026-09-24
    // production values -- FREE 12/3h, STANDER 80/3h, MIRACLE unlimited with a
    // fair-use guard). See src/lib/chatrestore/volume.ts. Safety exemption
    // first: SOS, ambiguous-but-possibly-crisis, and "get me a human" messages
    // never count and are never blocked, on any plan -- this check must run
    // before the volume gate, not after it.
    //
    // CovenantSubscription.messageCount is kept as a cheap hint elsewhere in
    // the app but is a FIXED window and is no longer authoritative for
    // enforcement; ChatUsageEvent rows in the trailing 3h are.
    const exemptFromVolumeCap = isSafetyExemptMessage(messageContent);
    if (!exemptFromVolumeCap) {
      const plan = await getUserPlan(userId);
      const volume = await checkChatVolume(userId, plan);
      if (!volume.ok) {
        const resetAtIso = volume.resetAt.toISOString();
        return NextResponse.json({
          // Reuses the existing upgrade_required contract the client already
          // reads (ChatInterface.tsx) -- false for the Miracle fair-use guard,
          // which is never an upsell moment, just a "slow down" moment.
          upgrade_required: !volume.fairUseGuard,
          fair_use_guard: volume.fairUseGuard,
          reset_at: resetAtIso,
          cap: volume.cap,
          plan: volume.plan,
          acknowledgement: volume.fairUseGuard ? 'One moment.' : "You've reached your message limit for now.",
          situation_summary: volume.fairUseGuard
            ? 'Messages are arriving faster than we can safely process.'
            : `You've used all ${volume.cap} messages available on your plan for this 3-hour window.`,
          confirmed_facts: [],
          important_unknowns: [],
          emotional_state: 'N/A',
          risk_level: 'low',
          immediate_grounding_action: volume.fairUseGuard
            ? 'Please wait a moment before sending another message.'
            : 'This is never a dead end -- if you need a person right now, use "Request A Human Help Now" below, any time.',
          next_steps: [],
          avoid_actions: [],
          biblical_principle: '',
          scripture_references: [],
          scripture_explanation: '',
          practical_assignment: '',
          personalised_prayer: '',
          recommended_pathway: '',
          follow_up_questions: [],
          human_escalation: { required: false, category: null, reason: null },
        });
      }
    }

    // A fixed-window hint only (see above) -- never gates anything. Skipped
    // entirely for an exempt (safety/handoff) turn, both because it must not
    // count and to avoid an empty Prisma `update` clause.
    if (!exemptFromVolumeCap) await prisma.covenantSubscription.upsert({
      where: { userId },
      update: { messageCount: { increment: 1 } },
      create: { userId, tier: 'FREE', messageCount: 1 },
    });

    // Step 1: Pre-flight -- rate limit, length, safety, then the firewall.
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
      // The trusted read, not the raw header: a safety event is evidence, and
      // the raw `x-forwarded-for` is whatever the caller chose to send.
      clientIp: rateLimitIp(req.headers),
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
    let comparisonSources: string[] = [];
    let comparisonScopeStatement: string | null = null;
    let evalOwnerId: string | null = null;
    let sermonTextForTurn = '';
    let doctrinalGuidance = '';
    // Which canon decides what counts as a book, and which edition decides
    // what the words are. Resolved from the member's own library and threaded
    // through the allowlist, the corpus lookup and the verifier, so all three
    // agree about which Bible this turn is being checked against. Defaults to
    // the platform's canon for a member who belongs to no library.
    let scripture = PLATFORM_SCRIPTURE_CONTEXT;
    let comparisonGrounding: string | null = null;
    // The member's church tradition, when they have one. Reaches SIE as
    // additive context on a contested passage and nothing more.
    let churchTradition: string | null = null;
    // Passages from the contributed libraries this member has in reach. Held
    // for after the verifier: an attribution is recorded only for a passage
    // the FINAL, gated answer actually used.
    let knowledgeHits: KnowledgeHit[] = [];
    let knowledgeGrounding: string | null = null;
    try {
      if (sessionUser?.subjectId) {
        const [churchIds, libraries] = await Promise.all([
          activeChurchIdsForSubject(sessionUser.subjectId),
          // Which contributed libraries this member chose, defaulting to their
          // congregation's fellowship (src/lib/knowledge/reach.ts). Usually
          // none or one; a member who belongs to no church can still have one.
          reachFor(sessionUser.subjectId),
        ]);

        // Embedded once and shared. Both corpora use the same model and width
        // (EMBEDDING_DIMENSIONS), so a second encode would cost a round trip
        // to say the same thing.
        const needsEmbedding = churchIds.length > 0 || libraries.length > 0;
        const queryEmbedding = needsEmbedding
          ? (await sermonAiAdapter.embed([messageContent]))[0]
          : null;

        if (churchIds.length > 0 && queryEmbedding) {
          // Hits arrive screened: any sentence carrying scripture the corpus
          // cannot vouch for is already cut, so the grounding, the allowlist
          // and the sermon text the verifier labels echoes against all see
          // only what a member may be shown.
          // The library, not the congregation. ownerForChurch creates the
          // church's owner on first use, so a church that has never uploaded
          // still resolves rather than throwing into the catch below.
          const ownerId = await ownerForChurch(churchIds[0]);
          scripture = await scriptureContextFor(ownerId);
          // Both arms get the member's own words: the vector arm as the
          // embedding above, the keyword arm as the text itself, so a question
          // naming a preacher, a hymn or "Ephesians 5:25" is found by the
          // words rather than guessed at semantically.
          const hits = await searchSermons({
            ownerId,
            queryEmbedding,
            queryText: messageContent,
          });
          // What the collection is called in the prompt follows the kind of
          // library it is. Only churches reach this branch today, so this is
          // always CHURCH in practice; it is read rather than hardcoded so the
          // wording is already right when an institution or an individual
          // library is wired in, instead of calling a person's own reading
          // their congregation's preaching.
          sermonGrounding = buildSermonGrounding(hits, await ownerKindFor(ownerId));
          // The sources the model may attribute a position to, which are
          // exactly the documents retrieval returned. Narrowing the field to
          // these makes an invented preacher unrepresentable rather than
          // discouraged -- the same move the allowlist makes for a verse, and
          // more necessary here, because there is no corpus against which a
          // fabricated attribution could be caught.
          const sourceGroups = groupBySource(hits);
          comparisonSources = sourceGroups.map((g) => g.label);
          // Authored here, not by the model, and merged before the verifier
          // like everything else that reaches a member. It names the library
          // searched and says that nothing outside it was, which is the
          // difference between "these sources agree" and "there is no
          // disagreement about this".
          comparisonScopeStatement = comparisonScope(sourceGroups).statement;
          // The library this question was asked of, kept for the capture at
          // the end of the turn. Set only here, so a turn where retrieval did
          // not run captures nothing: a question with no library behind it
          // cannot be judged by anyone.
          evalOwnerId = ownerId;
          for (const hit of hits) allowlistSources.push({ body: hit.content });
          sermonTextForTurn = hits.map((h) => h.content).join('\n');

          // The member's church may set a doctrinal emphasis. Additive only:
          // it is fenced (doctrinalGuidanceBlock names its own subordination),
          // and it adds NO scripture to the allowlist, so it can shape tone but
          // can never make a verse citable that the corpus does not vouch for.
          const doctrinal = await doctrinalContextFor(churchIds[0]);
          // Only the tradition LABEL is taken from the church profile, which is
          // the one place it is recorded: ownerTraditionProfile feeds the guidance
          // block and surfaces no label of its own. SIE reads this below, so
          // dropping it would quietly narrow the engine to tradition-neutral
          // passages for every member of a church.
          churchTradition = doctrinal.tradition;
          // The guidance text, though, is read from the library's own tradition
          // profile rather than the congregation's. The fence, the bound and the
          // marker-stripping are carried over unchanged from the church version:
          // widening who may write an emphasis does not widen what an emphasis
          // can do.
          doctrinalGuidance = await traditionGuidanceFor(ownerId);

          // Step 3c: the Theological Source Comparison Engine, as a SOURCE.
          //
          // Fires only when a curated question matches what was asked, so the
          // corpus decides rather than a classifier. When it does, the brief
          // carries the positions, the named people who hold them and what
          // each argues from -- and the block instructs the model to answer
          // about that subject from the brief rather than from its own
          // recollection. A model's memory of "the positions on divorce and
          // remarriage" is unsourced and unfalsifiable; a brief names somebody
          // the reader can go and read.
          //
          // Church members only, at their own churches' scope, so a
          // congregation set to OWN_ONLY sees only its own material here too.
          //
          // Inside the same try as the sermon grounding, and for the same
          // reason: this is an enhancement. A member must still get an answer
          // if the corpus is empty or the lookup fails.
          const comparison = await comparisonContextForChat({
            churchIds,
            message: messageContent,
            subjectId: sessionUser.subjectId,
            // The member's own canon and edition, resolved above. The comparison
            // corpus is shared, but the reader is not: their library decides
            // which Bible its passages are screened against.
            scripture,
          });
          if (comparison) {
            comparisonGrounding = comparison.grounding;
            // Citations only. The brief's verse text comes from the corpus, so
            // allowing those references is safe; the arguments about them are
            // somebody's reasoning and must not widen what may be cited.
            allowlistSources.push(...comparison.allowlistSources);
            // Appended, not replaced: the verifier labels a mis-worded
            // quotation as echoing a source it was actually shown, and this
            // turn was shown both the sermon passages and the brief.
            sermonTextForTurn = [sermonTextForTurn, comparison.sourceText]
              .filter(Boolean)
              .join('\n');
          }
        }

        if (libraries.length > 0 && queryEmbedding) {
          // One search per library, then merged by similarity. Each search
          // carries its own denominationId, so one library's passages can
          // never be returned for another -- the tenancy boundary is inside
          // searchKnowledge and is not re-implemented here.
          const perLibrary = await Promise.all(
            libraries.map((library) =>
              searchKnowledge({
                denominationId: library.denominationId,
                queryEmbedding,
                scripture,
                limit: MAX_GROUNDED_PASSAGES,
              })
            )
          );
          knowledgeHits = perLibrary
            .flat()
            .sort((a, b) => b.similarity - a.similarity)
            .slice(0, MAX_GROUNDED_PASSAGES);

          knowledgeGrounding = buildKnowledgeGrounding(knowledgeHits, {
            // Named only when one library is in reach. With two, naming either
            // would misdescribe half the passages.
            libraryName:
              libraries.length === 1
                ? (libraries[0].shortName ?? libraries[0].name)
                : undefined,
          });

          // Same treatment as a sermon passage: what the model was shown is
          // what the verifier may allow, and what it labels echoes against.
          for (const hit of knowledgeHits) allowlistSources.push({ body: hit.content });
          sermonTextForTurn = [sermonTextForTurn, ...knowledgeHits.map((h) => h.content)]
            .filter(Boolean)
            .join('\n');
        }
      }
    } catch (err) {
      console.error('[chat] church grounding unavailable', err);
    }

    // Pathway Context Injection (Phase 3)
    let pathwayContext = "";
    if (profile?.activePathway) {
      const pathwayArticle = await prisma.knowledgeBaseArticle.findFirst({
        where: {
          category: 'PATHWAY_DAY',
          title: { contains: `${profile.activePathway}: Day ${profile.pathwayDay}` }
        }
      });
      if (pathwayArticle) {
        allowlistSources.push({ reference: pathwayArticle.reference, body: pathwayArticle.content });
        pathwayContext = `
[PATHWAY MODULE - BEGIN]
The user is on Day ${profile.pathwayDay} of the '${profile.activePathway}' pathway.
Today's module is: "${pathwayArticle.title}"
Content: ${pathwayArticle.content}
Reference: ${pathwayArticle.reference}

Incorporate this module, explain its scripture in their situation, and
encourage them in this step. Do not introduce scripture from outside the
approved blocks.
[PATHWAY MODULE - END]`;
      }
    }

    // Step 3c: the Scripture Intelligence Engine.
    //
    // SIE classifies the member's situation, selects passages it holds
    // reviewed knowledge for, attaches their context, counselling
    // application and contraindications, flags contested interpretations,
    // and returns the citations this turn may use. It knows nothing about
    // which model is about to run: swapping the model changes the call
    // below and nothing inside the engine.
    //
    // Wrapped, because the member must still get an answer if the engine or
    // the corpus is unavailable -- and a failure yields NO citable
    // scripture rather than unchecked scripture, which is the direction a
    // guardrail must fail in.
    const counsellingMode = resolveMode(mode);
    let sie: Awaited<ReturnType<typeof resolveScripture>> | null = null;
    try {
      sie = await resolveScripture({
        text: guard.text,
        mode: counsellingMode,
        tradition: churchTradition,
      });
    } catch (err) {
      console.error('[chat] scripture intelligence engine unavailable', err);
    }

    // The mode instruction and the engine's approved-scripture block, in
    // that order. buildPromptSection keeps the safety floor attached to the
    // mode so the two cannot be separated by a later edit here.
    const modeInstruction = sie
      ? buildPromptSection(sie, counsellingMode)
      : // The engine failed. The mode instruction is pure and still
        // applies, so the member keeps the right posture and the safety
        // floor; they simply get no citable scripture this turn.
        sieModeInstruction(counsellingMode);

    // The member's own weekly check-in scores (journal), scores only -- the
    // private note never reaches the model. Personal-support exchanges only.
    const checkInContext =
      userId && clinical && sessionUser ? await checkInPromptContext(userId, sessionUser.role) : '';

    // Checked against the corpus before it can constrain anything: a typo in a
    // curated source must never become a verse the model may cite. Fails
    // closed -- if the corpus cannot be read, nothing is citable.
    //
    // SIE's own citations are already corpus-verified: the engine drops any
    // passage whose verse text it could not read, so a citation reaching
    // here has a row behind it. They are unioned in rather than re-checked.
    const curatedAllowlist = await filterToCorpus(
      buildAllowlist(allowlistSources, scripture.canon),
      scripture.translation
    );
    const scriptureAllowlist = Array.from(
      new Set([...curatedAllowlist, ...(sie?.allowlist ?? [])])
    ).sort();

    // Two independent lookups, run together so neither adds its latency to
    // the other. Both fail to an empty block, never to a failed turn.
    //
    // Web search, on by default when a key is configured. After the guard, so
    // a crisis message never reaches it, and fed the guard's text rather than
    // the raw message. The planner writes a de-identified query; the member's
    // words never go to the search provider. See src/lib/chatrestore/web-search.ts.
    //
    // Memory: what the member was carrying last time, on the first message of
    // a new thread only (counted by user turns, since a client may seed a
    // greeting), and only for a personal-support thread with a consented case
    // profile -- the same gate the assessment memory below sits behind.
    const firstUserTurn =
      Array.isArray(messages) &&
      messages.filter((m: { role?: string }) => m?.role === 'user').length === 1;
    const [web, previousContext] = await Promise.all([
      gatherWebContext(guard.text),
      clinical && profile && threadId && firstUserTurn
        ? previousConversationContext({
            db: prismaElevated as never,
            userId,
            currentThreadId: threadId,
          })
        : Promise.resolve(''),
    ]);

    // Predictive Escalation Engine: sentence velocity, sentiment decay, and punctuation distress
    const predictiveEscalation = analyzePredictiveEscalation(messages);

    const systemPrompt = `${SYSTEM_PROMPT_CONFIG.system_instruction}

${modeInstruction}

${sermonGrounding ?? ''}

${knowledgeGrounding ?? ''}

${comparisonGrounding ?? ''}

${doctrinalGuidance}

CURRENT ASSESSMENT MEMORY:
You are tracking 18 specific fields. Here is the current known state of this user's situation:
${JSON.stringify(existingAssessmentData, null, 2)}

INSTRUCTIONS FOR EXTRACTED FACTS:
If the user's latest message provides NEW or UPDATED information for any of the 18 fields, output an updated 'extracted_facts' object with the new value, confidence score, and the exact quote as sourceMessage. For fields that haven't changed, you do not need to repeat them unless you are increasing the confidence score.

${previousContext}

${pathwayContext}

${checkInContext}

${wrapScriptureContext(biblicalContext)}

${web.block}

${guard.degraded ? DEGRADED_SAFETY_INSTRUCTION : ''}
${detectHelpSeeking(messageContent) ? HELP_SEEKING_INSTRUCTION : ''}
${predictiveEscalation.flagged ? PREDICTIVE_ESCALATION_INSTRUCTION : ''}`;

    // Persist the assistant turn against the thread, the case profile, and
    // gamification -- exactly what the old onFinish did, now run only after
    // the turn has been verified. Every try/catch below is unchanged: a
    // persistence failure must never fail the user's turn.
    async function persistAssistantTurn(object: Record<string, unknown>) {
      // Persist the assistant turn against the thread, if there is one.
      if (threadId) {
        try {
          await prismaElevated.aiChatMessage.create({
            data: {
              conversationId: threadId,
              role: 'assistant',
              ...sealMessage(
                (object as { acknowledgement?: string }).acknowledgement ?? '',
                object as object
              ),
            },
          });
          await prismaElevated.aiConversation.update({
            where: { id: threadId },
            data: { updatedAt: new Date() },
          });
        } catch (e) {
          console.error('[chat] failed to persist assistant message', e);
        }
      }

      // What the member agreed to this turn, each filed under a reference the
      // member is never shown. Personal support only: a coach's workbench thread is
      // not where a member's commitments live.
      if (userId && clinical) {
        try {
          const refs = await recordAgreements({
            db: prismaElevated,
            userId,
            conversationId: threadId,
            turn: object,
          });
          if (refs.length > 0) console.log('[chat] filed agreements', refs.join(', '));
        } catch (e) {
          console.error('[chat] failed to file agreements', e);
        }
      }
      // Save the resulting facts and analysis back to the CovenantCaseProfile.
      // Gated on `clinical` and on the profile already existing: a provider
      // workbench or business thread must never mine assessment facts into
      // anyone's health record, and a personal thread must not open one that
      // was never consented to. Those two guards are the load-bearing ones and
      // are unchanged.
      //
      // What did change: this used to be gated on `object.extracted_facts` too,
      // and so threw the risk grade away. `risk_level` is REQUIRED on every
      // turn (covenant-response-schema.ts) while `extracted_facts` is the
      // "only if something new emerged" field and is null on most turns -- so a
      // member the assistant graded `urgent` while she repeated herself had
      // that grade produced and discarded. The review queue then read
      // {riskLevel: null} and admitted her at NORMAL with a 24-hour clock.
      if (userId && clinical && profile) {
        const facts = (object.extracted_facts ?? null) as Record<string, any> | null;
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

        // Re-checked against the contract rather than trusted. `object` is the
        // sanitised turn, typed as a bag of unknowns, and a grade outside the
        // enum would be stored as a value src/lib/reviews/priority.ts cannot
        // map -- which it reads as NORMAL, the silent failure this write
        // exists to end. Parsing from the schema means the four spellings are
        // never retyped here.
        const grade = covenantResponseSchema.shape.risk_level.safeParse(object.risk_level);

        const data: { assessmentData?: Record<string, any>; riskLevel?: string } = {};
        if (facts) data.assessmentData = mergedData;
        if (grade.success) data.riskLevel = grade.data;

        if (Object.keys(data).length > 0) {
          try {
            const updated = await prismaElevated.covenantCaseProfile.update({
              where: { userId },
              data,
            });
            console.log("Updated case profile memory for user:", userId);

            // Auto-generate the 7-day restoration plan once the case is ready:
            // pathway is set AND at least 6 of the 18 assessment fields have a value.
            // Fire-and-forget -- the chat response has already streamed to the user.
            //
            // Still gated on new facts having arrived this turn. Nothing about
            // the fact count can have changed on a turn that only re-graded
            // risk, so running it there would re-ask the same question of the
            // same data on every single turn.
            const filledFields = Object.values(mergedData as Record<string, { value?: unknown }>)
              .filter((f) => f && f.value !== undefined && f.value !== null).length;
            if (facts && updated.activePathway && filledFields >= 6) {
              maybeAutoGeneratePlan(updated.id).catch((err) =>
                console.error('[chat->plan] auto-generate failed', err)
              );
            }

          } catch (e) {
            console.error("Failed to update case profile", e);
          }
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

    // Generated in full, then checked, then sent. The clients already read the
    // entire body before rendering, so streaming bought no perceived speed --
    // it only cost us the chance to catch a fabricated verse before a woman in
    // crisis read it as Scripture.
    const generated = await generateObject({
      // Qwen3.6-35B-A3B on Together AI: the full-guidance SKU. This is the reply
      // a woman in crisis reads, so it is the larger model, not the triage one.
      model: restoreModel(RESTORE_70B),
      schema: covenantResponseSchemaFor(scriptureAllowlist, web.urls, comparisonSources),
      // Pinned, not left to the provider default. Without strict decoding the
      // allowlist enum stops constraining generation at all. The Together
      // provider keeps the 'openai' provider id (see src/lib/ai/together.ts),
      // so this option still reaches the request.
      providerOptions: { openai: { strictJsonSchema: true } },
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.slice(0, -1),
        { ...messages[messages.length - 1], content: guard.text },
      ],
      temperature: 0.7,
    }).catch((err) => {
      console.error('[chat] generation failed', err);
      return null;
    });

    // Merged BEFORE the verifier, not after it.
    //
    // This used to sit between verifyAndSanitiseTurn and the response, so the
    // object that was persisted and sent to a member in crisis was not the
    // object the scripture gate had passed. The injected reason is a fixed
    // constant with no citation in it today, so nothing was ever fabricated --
    // but the whole premise of the gate is catching an invented verse before a
    // woman in crisis reads it as Scripture, and a mutation after the gate is
    // one edit away from carrying one. That edit would fail no test and no
    // build; a comment asking for it not to be made would not have stopped it.
    //
    // Nothing is lost by moving it. predictiveEscalation is computed above from
    // `messages` alone and depends on nothing the model returned, so the merged
    // object is exactly what the verifier now reads -- and sanitiseResponse
    // rebuilds every key it is given, so these two survive a turn that had
    // citations cut out of it.
    const merged = withSourceScope(
      withPredictiveEscalation(generated?.object, predictiveEscalation),
      comparisonScopeStatement
    );

    const outcome = await guardTurn({
      object: merged,
      allowlist: scriptureAllowlist,
      // Bound to this library's edition. Passing the bare function would check
      // a Catholic library's quotations against the Protestant corpus, so
      // every faithful quotation of a deuterocanonical verse would be reported
      // as a misquote of a verse that is simply absent.
      lookupVerses: (citations) => lookupVerses(citations, scripture.translation),
      sermonText: sermonTextForTurn,
      canon: scripture.canon,
    });

    for (const event of outcome.events) {
      recordFirewallEvent({
        subjectId: sessionUser?.subjectId ?? null,
        verdictKind: event.verdictKind,
        ruleId: event.ruleId,
        route: 'chatrestore/chat',
      });
    }

    if (outcome.persisted === null) {
      return NextResponse.json(UNVERIFIABLE_TURN);
    }

    const object = outcome.persisted as Record<string, unknown>;

    // What remains after the gate sets no text on the turn: it reads the
    // category the gate has already seen and raises a boolean and an enum
    // value, neither of which can carry a citation, so this cannot put
    // anything in front of a member that the verifier did not read.
    //
    // An emergency category must do what the pre-flight crisis path does, not
    // just sit in a field: lock the thread server-side (so a reload does not
    // clear it), show the emergency screen (applyEscalationCategory raises the
    // fields the client's crisis lock reads), grade the case urgent for the
    // review queue (persisted below), and tell a human.
    const escalation = applyEscalationCategory(object);

    // The counselor offer is shown only to a member who asked for a person and
    // whose handoff details are all known (rule 6). Runs after everything that
    // can raise the offer -- the model, the category above, predictive
    // escalation -- and only ever lowers a boolean. The emergency path is
    // untouched by it.
    gateCounselorOffer(object);

    // Keep the member's question for evaluation, if they have agreed to it.
    //
    // Placed here and not earlier on purpose. By this point the turn has
    // passed the safety guard (which returns before retrieval, so a crisis
    // message never reaches this line at all) and has a final risk grade and
    // escalation decision, which are what captureEvalQuestion withholds on.
    //
    // Not awaited, and it never throws: a member asked for help, not to
    // contribute to a dataset, and failing their turn because an evaluation
    // row could not be written would be the wrong way round. evalOwnerId is
    // null unless retrieval ran, so a turn with no library keeps nothing.
    if (evalOwnerId) {
      void captureEvalQuestion({
        ownerId: evalOwnerId,
        subjectId: sessionUser?.subjectId ?? null,
        questionText: messageContent,
        riskLevel: typeof object.risk_level === 'string' ? object.risk_level : null,
        escalated: escalation.emergency === true,
      });
    }

    if (escalation.emergency) {
      await lockConversationForSafety(userId, threadId ?? undefined);
      await recordModelDetectedCrisis({
        userId,
        subjectId: sessionUser?.subjectId ?? null,
        caseId: profile?.id,
        messageContent,
      });
    }

    await persistAssistantTurn(object);

    // Attribution, recorded from the FINAL answer and not from what was
    // retrieved.
    //
    // Deliberately after the scripture gate. If the verifier cut the sentence
    // that quoted a contributor, the contributor was not credited in front of
    // anyone, and recording that they were would make their own attribution
    // report disagree with what the member actually read.
    //
    // usedPassages under-counts rather than over-counts (see quoted.ts), and
    // the whole persisted object is searched rather than one field, so a
    // quotation is found wherever in the turn it landed. Best effort: a
    // missing row is a gap in a report, a thrown error here would be a member
    // not answered.
    if (knowledgeHits.length > 0) {
      const used = usedPassages(JSON.stringify(object), knowledgeHits);
      if (used.length > 0) {
        recordAttributions(
          used.map((hit) => ({
            resourceId: hit.resourceId,
            chunkId: hit.chunkId,
            denominationId: hit.denominationId,
            contributorId: hit.contributorId,
            surface: 'AI_ANSWER' as const,
            attributedAs: hit.attributedAs,
          }))
        ).catch((err) => console.error('[chat] attribution not recorded', err));
      }
    }

    // Counted only now that the turn is confirmed both non-exempt by the
    // cheap pre-check AND not an emergency the full pipeline discovered on
    // its own -- a message that turned out to be a crisis must never count
    // against the cap just because the local classifier missed it.
    if (!exemptFromVolumeCap && !escalation.emergency) {
      recordChatUsage(userId).catch((err) => console.error('[chat] failed to record usage', err));
    }

    return NextResponse.json(object);

  } catch (error) {
    console.error("Chat API error:", error);
    return NextResponse.json({ error: "Failed to process chat" }, { status: 500 });
  }
}
