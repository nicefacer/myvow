// 7-Day Restoration Plan generation
// Template skeleton per pathway (scripture, prayer, boundary, communication, progress check pre-authored)
// LLM personalizes: emotionalFocus, actionItem, reflectionPrompt — tuned to the user's assessment.
//
// Design choice: templates keep the plan theologically stable and testable; the LLM only touches
// human-facing tone/action fields. If TOGETHER_API_KEY is missing, falls back to pure template.
//
// The model is Qwen3.6-35B-A3B on Together AI (the full-guidance SKU): a
// structured restoration plan is the larger model's job, not the triage one's.

import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import { scanCitations } from '@/lib/scripture/citations'
import { SYSTEM_PROMPT_CONFIG } from '@/lib/ai-prompt-config'
import { togetherClient, hasTogetherKey } from '@/lib/ai/together'
import { togetherModelFor, RESTORE_70B } from '@/lib/ai/models'

type PlanDayTemplate = {
  emotionalFocus: string
  scripture: string
  scriptureReference: string
  actionItem: string
  communicationAction: string
  boundaryAction: string
  prayer: string
  reflectionPrompt: string
  progressCheck: string
}

// Fallback / default pathway used when the user's activePathway doesn't match a known template.
const DEFAULT_PATHWAY = 'General Support'

// ---------------- TEMPLATES ----------------
// Six pathways per Developer PRD §14. Each is a full 7-day skeleton — safe to ship without any LLM.
// Field defaults are intentionally quiet and scriptural; LLM personalization overrides three of them.
//
// Verse text is the World English Bible (public domain) and must match the
// committed corpus -- covenant-plan-scripture.test.ts asserts it. Do not paste
// in NIV/ESV/NASB/NKJV wording: those are copyrighted, and quoting them at
// commercial scale needs a license we do not hold.
const templates: Record<string, PlanDayTemplate[]> = {
  'First 72 Hours After Discovery': [
    {
      emotionalFocus: 'Stillness before action',
      scripture: 'Be still, and know that I am God.',
      scriptureReference: 'Psalm 46:10',
      actionItem: 'Do nothing that cannot be undone tomorrow. No major messages, no packed bags, no calls to family.',
      communicationAction: 'If he speaks to you, respond with three words or fewer. Silence is a full sentence.',
      boundaryAction: 'You do not have to explain your face today. If asked, say only: "I need a quiet day."',
      prayer: 'Father, I cannot see straight. Hold me in the stillness. Amen.',
      reflectionPrompt: 'What am I feeling right now, without judging it?',
      progressCheck: 'You made it through the day without a permanent decision.',
    },
    {
      emotionalFocus: 'Anchoring your identity in Christ',
      scripture: 'This hope we have as an anchor of the soul, a hope both sure and steadfast',
      scriptureReference: 'Hebrews 6:19',
      actionItem: 'Write down three things that are true of you in Christ — regardless of what he does next.',
      communicationAction: 'Text one safe person: "I am walking through something hard. I do not need advice, only prayer."',
      boundaryAction: 'Guard your phone. No scrolling for evidence tonight.',
      prayer: 'Lord, my worth is not up for a vote in his heart. Anchor me. Amen.',
      reflectionPrompt: 'Who am I when the marriage is stripped away?',
      progressCheck: 'You named three unshakeable truths about your identity.',
    },
    {
      emotionalFocus: 'Establishing a first boundary',
      scripture: 'Keep your heart with all diligence, for out of it is the wellspring of life.',
      scriptureReference: 'Proverbs 4:23',
      actionItem: 'Establish one physical or emotional boundary that protects your peace while the dust settles.',
      communicationAction: 'State the boundary once, clearly, without argument: "I need X. That is not up for debate."',
      boundaryAction: 'The boundary is not a punishment. It is protection.',
      prayer: 'God, grace does not mean I accept ongoing harm. Show me the line. Amen.',
      reflectionPrompt: 'What one thing must be true for me to feel safe in my own home this week?',
      progressCheck: 'You have named and communicated one boundary.',
    },
    {
      emotionalFocus: 'Grieving what was',
      scripture: 'Blessed are those who mourn, for they shall be comforted.',
      scriptureReference: 'Matthew 5:4',
      actionItem: 'Give yourself 20 minutes to grieve — set a timer, cry, journal, whatever comes. Then close the timer and take a walk.',
      communicationAction: 'You do not owe anyone a smile today.',
      boundaryAction: 'No numbing. No scrolling, drinking, or shopping through the grief.',
      prayer: 'Lord, I bring you all of this loss. Do not let me stuff it. Amen.',
      reflectionPrompt: 'What am I mourning today that I have not let myself name?',
      progressCheck: 'You let yourself feel it without running.',
    },
    {
      emotionalFocus: 'Choosing wise counsel',
      scripture: 'Where there is no counsel, plans fail; but in a multitude of counselors they are established.',
      scriptureReference: 'Proverbs 15:22',
      actionItem: 'Identify one wise, discreet person (pastor, mature woman, counsellor) and reach out to schedule a conversation.',
      communicationAction: 'When you tell them, tell the facts — not the interpretations. Keep it short.',
      boundaryAction: 'Not everyone earns your story. Choose one.',
      prayer: 'Father, put a Nathan in my life. Amen.',
      reflectionPrompt: 'Whose counsel have I trusted before that bore good fruit?',
      progressCheck: 'You reached out to one wise voice.',
    },
    {
      emotionalFocus: 'Small acts of self-care',
      scripture: 'Or don’t you know that your body is a temple of the Holy Spirit who is in you, whom you have from God?',
      scriptureReference: '1 Corinthians 6:19',
      actionItem: 'Do one physical act of care today — a meal, a walk, water, a shower without rushing.',
      communicationAction: 'When someone asks how you are, it is enough to say: "I am walking through it."',
      boundaryAction: 'You are not required to be productive today.',
      prayer: 'God, help me care for the body you gave me even when my heart is broken. Amen.',
      reflectionPrompt: 'What is one gentle thing my body needs from me?',
      progressCheck: 'You cared for your body without shame.',
    },
    {
      emotionalFocus: 'One step forward, together with God',
      scripture: 'Yahweh will fight for you, and you shall be still.',
      scriptureReference: 'Exodus 14:14',
      actionItem: 'Choose one small, forward-facing action for tomorrow — not a fix, just a next step.',
      communicationAction: 'You do not need to announce your plan. Walk it.',
      boundaryAction: 'The next 7 days belong to you and God, not to his timeline.',
      prayer: 'Lord, you are already in tomorrow. I trust you with it. Amen.',
      reflectionPrompt: 'What is one small step God is asking me to take next?',
      progressCheck: 'You survived the first week and stood.',
    },
  ],
  'Rebuilding Trust': [
    {
      emotionalFocus: 'Distinguishing forgiveness from trust',
      scripture: 'bearing with one another, and forgiving each other',
      scriptureReference: 'Colossians 3:13',
      actionItem: 'Write two lists: "I forgive you for…" and "I am waiting to see…". The first frees your soul. The second protects your discernment.',
      communicationAction: 'Say aloud (to yourself if not to him): "I forgive you. And trust will take time."',
      boundaryAction: 'Forgiveness is not the same as forgetting or agreeing that it did not happen.',
      prayer: 'Lord, help me forgive freely and trust wisely. Amen.',
      reflectionPrompt: 'What did I confuse for trust before that was really just hope?',
      progressCheck: 'You named the difference between forgiveness and trust.',
    },
    {
      emotionalFocus: 'Looking for fruit, not words',
      scripture: 'Therefore produce fruit worthy of repentance!',
      scriptureReference: 'Matthew 3:8',
      actionItem: 'Note one specific action he has taken this week that shows change (or note that there is none).',
      communicationAction: 'When he offers words, thank him and wait to see what follows.',
      boundaryAction: 'Words without matching actions are not evidence of repentance.',
      prayer: 'God, give me eyes to see fruit and patience to wait for it. Amen.',
      reflectionPrompt: 'What would real, sustained change look like to me?',
      progressCheck: 'You are watching for fruit, not just words.',
    },
    {
      emotionalFocus: 'Naming your needs clearly',
      scripture: 'But let your ‘Yes’ be ‘Yes’ and your ‘No’ be ‘No.’',
      scriptureReference: 'Matthew 5:37',
      actionItem: 'Name one specific thing you need from him this week (transparency about location, a full week of no contact with a person, etc.).',
      communicationAction: 'Ask directly and without apology. Then let his response be his response.',
      boundaryAction: 'You are not asking for a favor. You are naming a need.',
      prayer: 'Father, help me speak clearly what my heart needs. Amen.',
      reflectionPrompt: 'What have I been quietly needing that I have not asked for?',
      progressCheck: 'You named a need out loud.',
    },
    {
      emotionalFocus: 'Guarding against re-injury',
      scripture: 'A prudent man sees danger and hides himself',
      scriptureReference: 'Proverbs 22:3',
      actionItem: 'Identify one situation this week that risks re-opening the wound. Plan how to avoid or navigate it.',
      communicationAction: 'It is okay to say: "I am not ready for that conversation yet."',
      boundaryAction: 'Trust rebuilds inside safety, not exposure.',
      prayer: 'God, teach me to be gentle with my own wound. Amen.',
      reflectionPrompt: 'What situation this week could set me back if I do not plan for it?',
      progressCheck: 'You made a plan to protect your healing.',
    },
    {
      emotionalFocus: 'Consistent, small transparency',
      scripture: 'He who walks blamelessly walks surely, but he who perverts his ways will be found out.',
      scriptureReference: 'Proverbs 10:9',
      actionItem: 'Look for three small acts of transparency from him today (unprompted updates, open phone, honesty about small things). Note them.',
      communicationAction: 'When you see it, name it: "I noticed you told me before I asked. That mattered."',
      boundaryAction: 'You reward the direction, not the destination.',
      prayer: 'Lord, give me the grace to see small good.',
      reflectionPrompt: 'What small acts of honesty have I overlooked because I was watching for the big ones?',
      progressCheck: 'You named three small acts of transparency.',
    },
    {
      emotionalFocus: 'Rebuilding your own inner life',
      scripture: 'Strength and dignity are her clothing. She laughs at the time to come.',
      scriptureReference: 'Proverbs 31:25',
      actionItem: 'Reclaim one thing that is just yours this week — a friendship, a hobby, a Bible study, a walking route.',
      communicationAction: 'You do not need his permission to be a whole person.',
      boundaryAction: 'Your rebuilding is not conditional on his.',
      prayer: 'Father, I am not waiting on him to become myself again. Amen.',
      reflectionPrompt: 'What part of me have I set aside that I want back?',
      progressCheck: 'You reclaimed something that is just yours.',
    },
    {
      emotionalFocus: 'One step toward tomorrow',
      scripture: 'being confident of this very thing, that he who began a good work in you will complete it until the day of Jesus Christ.',
      scriptureReference: 'Philippians 1:6',
      actionItem: 'Set one measurable expectation for the next 30 days — one bridge, one condition, one prayer.',
      communicationAction: 'Share the expectation with him if it is his to meet. Keep it kind and specific.',
      boundaryAction: 'Trust is rebuilt in seasons, not moments.',
      prayer: 'Lord, you are not done here. Neither am I. Amen.',
      reflectionPrompt: 'What is the one thing that would tell me — in 30 days — that trust is growing again?',
      progressCheck: 'You set a measurable expectation for the next season.',
    },
  ],
}

// Any pathway not explicitly templated falls back to a generic 7-day cycle
const GENERIC_TEMPLATE: PlanDayTemplate[] = [
  {
    emotionalFocus: 'Grounding',
    scripture: 'casting all your worries on him, because he cares for you.',
    scriptureReference: '1 Peter 5:7',
    actionItem: 'Take five deep breaths and write down one true thing about God.',
    communicationAction: 'You do not owe anyone your explanation today.',
    boundaryAction: 'Rest is holy.',
    prayer: 'Father, hold me today. Amen.',
    reflectionPrompt: 'Where do I need God to meet me right now?',
    progressCheck: 'You paused and prayed.',
  },
  {
    emotionalFocus: 'Identity',
    scripture: 'But you are a chosen race, a royal priesthood, a holy nation, a people for God’s own possession',
    scriptureReference: '1 Peter 2:9',
    actionItem: 'Write down three truths about who you are in Christ.',
    communicationAction: 'Speak one true thing about yourself out loud.',
    boundaryAction: 'Your worth is not up for debate.',
    prayer: 'Lord, remind me who I am. Amen.',
    reflectionPrompt: 'Who has God said I am?',
    progressCheck: 'You reclaimed your identity in Christ today.',
  },
  {
    emotionalFocus: 'Boundary',
    scripture: 'Keep your heart with all diligence, for out of it is the wellspring of life.',
    scriptureReference: 'Proverbs 4:23',
    actionItem: 'Name one thing you will protect this week.',
    communicationAction: 'State one boundary clearly, without argument.',
    boundaryAction: 'Boundaries are for protection, not punishment.',
    prayer: 'God, give me the courage to guard my heart. Amen.',
    reflectionPrompt: 'What am I letting through the gate that should not be?',
    progressCheck: 'You named a boundary.',
  },
  {
    emotionalFocus: 'Grief',
    scripture: 'Blessed are those who mourn, for they shall be comforted.',
    scriptureReference: 'Matthew 5:4',
    actionItem: 'Give yourself 15 minutes to feel it, then get up.',
    communicationAction: 'You do not owe anyone a smile today.',
    boundaryAction: 'No numbing.',
    prayer: 'Lord, I bring this grief to you. Amen.',
    reflectionPrompt: 'What am I mourning today?',
    progressCheck: 'You let yourself feel it.',
  },
  {
    emotionalFocus: 'Counsel',
    scripture: 'Where there is no counsel, plans fail; but in a multitude of counselors they are established.',
    scriptureReference: 'Proverbs 15:22',
    actionItem: 'Reach out to one wise, safe person.',
    communicationAction: 'Share only what is needed.',
    boundaryAction: 'Not everyone earns your full story.',
    prayer: 'God, send me a wise voice. Amen.',
    reflectionPrompt: 'Whose counsel has borne good fruit for me before?',
    progressCheck: 'You reached out to a wise voice.',
  },
  {
    emotionalFocus: 'Care',
    scripture: 'Or don’t you know that your body is a temple of the Holy Spirit who is in you, whom you have from God?',
    scriptureReference: '1 Corinthians 6:19',
    actionItem: 'Do one physical act of gentle self-care.',
    communicationAction: '"I am walking through it" is a full answer.',
    boundaryAction: 'You do not have to be productive today.',
    prayer: 'Father, teach me to care for this body. Amen.',
    reflectionPrompt: 'What is one gentle thing I need?',
    progressCheck: 'You cared for yourself.',
  },
  {
    emotionalFocus: 'Forward step',
    scripture: 'Yahweh will fight for you, and you shall be still.',
    scriptureReference: 'Exodus 14:14',
    actionItem: 'Choose one small forward-facing step for the coming week.',
    communicationAction: 'Walk it. You do not need to announce it.',
    boundaryAction: 'The pace belongs to God, not to anyone else.',
    prayer: 'Lord, you are already in tomorrow. Amen.',
    reflectionPrompt: 'What is God asking me to do next?',
    progressCheck: 'You finished the week standing.',
  },
]

function getTemplate(pathway: string | null | undefined): PlanDayTemplate[] {
  if (!pathway) return GENERIC_TEMPLATE
  return templates[pathway] ?? GENERIC_TEMPLATE
}

// Personalize three fields (emotionalFocus, actionItem, reflectionPrompt) using the LLM.
// Safe to skip: on any error / missing key, returns the template unchanged.
/**
 * Takes the model's rewrite only when it cites no scripture.
 *
 * These three fields are rendered in the same card as the day's verse, and the
 * verse itself is template-authored WEB text that a test pins. The rewrite was
 * governed by nothing but a line in the prompt asking the model not to
 * contradict the reference -- a polite request to a language model, which is
 * the exact arrangement the scripture guardrail exists to replace.
 *
 * The plan has no retrieval and therefore no allowlist, so there is nothing to
 * check a citation against. Any citation at all here is unverifiable, and the
 * pre-authored template line is a good answer, so we simply keep that instead.
 */
export function keepIfCitationFree(candidate: string | undefined, fallback: string): string {
  const text = (candidate || fallback).slice(0, 240)
  return scanCitations(text).length > 0 ? fallback : text
}

async function personalizeDays(
  days: PlanDayTemplate[],
  assessment: Record<string, unknown>,
  pathway: string
): Promise<PlanDayTemplate[]> {
  if (!hasTogetherKey()) return days

  try {
    const client = togetherClient()
    const assessmentSummary = summarizeAssessment(assessment)

    const skeleton = days.map((d, i) => ({
      day: i + 1,
      scriptureReference: d.scriptureReference,
      originalEmotionalFocus: d.emotionalFocus,
      originalActionItem: d.actionItem,
      originalReflectionPrompt: d.reflectionPrompt,
    }))

    const completion = await client.chat.completions.create({
      model: togetherModelFor(RESTORE_70B),
      temperature: 0.6,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: SYSTEM_PROMPT_CONFIG.covenant_plan_instruction,
        },
        {
          role: 'user',
          content: JSON.stringify({
            pathway,
            assessmentSummary,
            skeleton,
            instruction:
              'Return one JSON object with a "days" array of 7 items. Rewrite emotionalFocus, actionItem, reflectionPrompt for each day so they specifically address her situation. Preserve the day-by-day arc.',
          }),
        },
      ],
    })

    const raw = completion.choices[0]?.message?.content
    if (!raw) return days

    const parsed = JSON.parse(raw) as { days?: Array<{ day?: number; emotionalFocus?: string; actionItem?: string; reflectionPrompt?: string }> }
    if (!Array.isArray(parsed.days) || parsed.days.length === 0) return days

    return days.map((d, i) => {
      const match = parsed.days!.find((p) => p.day === i + 1) ?? parsed.days![i]
      if (!match) return d
      return {
        ...d,
        emotionalFocus: keepIfCitationFree(match.emotionalFocus, d.emotionalFocus),
        actionItem: keepIfCitationFree(match.actionItem, d.actionItem),
        reflectionPrompt: keepIfCitationFree(match.reflectionPrompt, d.reflectionPrompt),
      }
    })
  } catch (err) {
    console.error('[covenant-plan] LLM personalization failed, using template', err)
    return days
  }
}

function summarizeAssessment(assessment: Record<string, unknown>): string {
  const keys = Object.keys(assessment).slice(0, 12)
  if (keys.length === 0) return 'No prior assessment yet.'
  const parts: string[] = []
  for (const k of keys) {
    const v = assessment[k] as { value?: unknown } | undefined
    if (v && v.value !== undefined && v.value !== null) {
      parts.push(`${k}: ${String(v.value).slice(0, 80)}`)
    }
  }
  return parts.join(' | ') || 'Assessment in progress.'
}

// ---------------- PUBLIC API ----------------
export type GenerateResult = {
  planId: string
  created: boolean
  status: 'ACTIVE' | 'REGENERATED' | 'EXISTING'
}

/**
 * Idempotent: returns the existing ACTIVE plan if one exists (unless force=true).
 * When force=true, archives the current ACTIVE plan and generates a new one.
 */
export async function generatePlanForCase(
  caseProfileId: string,
  opts: { force?: boolean } = {}
): Promise<GenerateResult> {
  // covenant_case_profiles is a Phase-1 RLS table (Slice 7); this and
  // maybeAutoGeneratePlan below take a caseProfileId, not a userId/role, and
  // are called both from the member's own plan request and from the chat
  // route's auto-trigger path -- threading caller identity through both call
  // sites was deferred rather than risked in this pass, so both stay on the
  // elevated client. Ownership is already established by the caller before
  // reaching here (ensureCaseProfile / the chat route's own profile lookup).
  const profile = await prismaElevated.covenantCaseProfile.findUnique({ where: { id: caseProfileId } })
  if (!profile) throw new Error(`case_profile_not_found:${caseProfileId}`)

  const existing = await prisma.restorationPlan.findFirst({
    where: { caseProfileId, status: 'ACTIVE' },
  })
  if (existing && !opts.force) {
    return { planId: existing.id, created: false, status: 'EXISTING' }
  }

  if (existing && opts.force) {
    await prisma.restorationPlan.update({
      where: { id: existing.id },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    })
  }

  const pathway = profile.activePathway ?? DEFAULT_PATHWAY
  const template = getTemplate(pathway)
  const personalized = await personalizeDays(
    template,
    profile.assessmentData as Record<string, unknown>,
    pathway
  )

  const plan = await prisma.restorationPlan.create({
    data: {
      caseProfileId,
      pathway,
      status: 'ACTIVE',
      startDate: new Date(),
      generationNotes: hasTogetherKey() ? `${RESTORE_70B} personalized` : 'template only',
      days: {
        create: personalized.map((d, i) => ({
          dayNumber: i + 1,
          emotionalFocus: d.emotionalFocus,
          scripture: d.scripture,
          scriptureReference: d.scriptureReference,
          actionItem: d.actionItem,
          communicationAction: d.communicationAction,
          boundaryAction: d.boundaryAction,
          prayer: d.prayer,
          reflectionPrompt: d.reflectionPrompt,
          progressCheck: d.progressCheck,
        })),
      },
    },
  })

  return { planId: plan.id, created: true, status: opts.force ? 'REGENERATED' : 'ACTIVE' }
}

export async function getActivePlanForCase(caseProfileId: string) {
  return prisma.restorationPlan.findFirst({
    where: { caseProfileId, status: 'ACTIVE' },
    include: { days: { orderBy: { dayNumber: 'asc' } } },
  })
}

// Convenience for the auto-trigger path from the chat route.
// Only generates if the profile has an activePathway AND no ACTIVE plan yet.
export async function maybeAutoGeneratePlan(caseProfileId: string): Promise<void> {
  try {
    const profile = await prismaElevated.covenantCaseProfile.findUnique({ where: { id: caseProfileId } })
    if (!profile?.activePathway) return
    const existing = await prisma.restorationPlan.findFirst({
      where: { caseProfileId, status: 'ACTIVE' },
      select: { id: true },
    })
    if (existing) return
    await generatePlanForCase(caseProfileId)
  } catch (err) {
    console.error('[covenant-plan] auto-generate failed', err)
  }
}
