/**
 * The ChatRestore use-case library: one card per situation, one page per card.
 *
 * Why a data module rather than nine hand-written pages. A use case is a
 * promise about what the product does in a specific hour of someone's life,
 * and the only way to keep nine of those promises in step with each other --
 * and with the pipeline they describe -- is to write them in one place where
 * they can be read side by side. The index page renders the cards; the
 * `[slug]` route renders the page; neither holds any copy of its own.
 *
 * Rules for this file, which matter more here than in most content modules:
 *
 * - Nothing describes a capability the product does not have. Every `pipeline`
 *   stage maps to the real orchestrator (src/app/api/chatrestore/chat/route.ts),
 *   every item in `returns` is a field of the structured-response contract in
 *   src/lib/ai-about.ts or an artefact that exists in the schema, and anything
 *   planned-but-unbuilt is marked `planned` so the page prints it as planned.
 *   The Responsible AI Policy at /responsible-ai is the governing document; a
 *   claim that cannot be made there cannot be made here.
 * - No outcome statistics, success rates, or testimonials. We have none worth
 *   publishing, and a restoration product inventing them is the specific
 *   failure this file is written to avoid.
 * - `limits` is not a disclaimer appended for lawyers. It is the half of the
 *   answer that tells a reader in a hard hour what this will not do for them,
 *   which is the half that stops someone waiting on software instead of
 *   calling a person.
 */
import {
  BookOpenText,
  Church,
  HeartHandshake,
  Hourglass,
  MessageSquareWarning,
  MoonStar,
  Stethoscope,
  UserRoundSearch,
  Waypoints,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type UseCaseCategoryId = 'standing' | 'couples' | 'church' | 'practitioners'

export interface UseCaseCategory {
  id: UseCaseCategoryId
  label: string
  /** One line on who this group is for, shown above the cards. */
  blurb: string
}

/** The four audiences, in the order the index page lists them. */
export const USE_CASE_CATEGORIES: readonly UseCaseCategory[] = [
  {
    id: 'standing',
    label: 'For the spouse standing alone',
    blurb:
      'One person is carrying the marriage right now. These are the hours that happen without a counsellor in the room.',
  },
  {
    id: 'couples',
    label: 'For couples rebuilding',
    blurb:
      'Both of you are still in it, and the work is no longer about whether to stay but about what to do this week.',
  },
  {
    id: 'church',
    label: 'For pastors and churches',
    blurb:
      'Pastoral care that outgrew the staff rota, with the escalation paths that keep a person in the loop where a person is needed.',
  },
  {
    id: 'practitioners',
    label: 'For counsellors and coaches',
    blurb:
      'The fortnight between two appointments, and what happens in it.',
  },
]

export interface UseCaseStage {
  title: string
  body: string
}

export interface UseCase {
  slug: string
  /** Card and page headline. */
  title: string
  category: UseCaseCategoryId
  /** Short audience tag printed on the card, e.g. "Standing wife, week one". */
  tag: string
  /** The card blurb, and the page's meta description. */
  summary: string
  icon: LucideIcon
  /** The situation, in the reader's terms, before any product talk. */
  situation: readonly string[]
  /** What the product actually does, mapped to the real pipeline. */
  pipeline: readonly UseCaseStage[]
  /** What comes back. Fields of the response contract, or real artefacts. */
  returns: readonly string[]
  /** Opening messages that work. Written as a person would type them. */
  openers: readonly string[]
  /** What this will not do. Printed as prominently as the rest. */
  limits: readonly string[]
  /** Set when the use case leans on something not yet built. */
  planned?: string
}

export const USE_CASES: readonly UseCase[] = [
  {
    slug: 'standing-alone',
    title: 'Standing for a marriage by yourself',
    category: 'standing',
    tag: 'One spouse, no agreement',
    summary:
      'Your spouse has left, or has stopped trying, and every piece of advice you are given assumes two willing people. This is the lane for one.',
    icon: HeartHandshake,
    situation: [
      'The marriage has one person working on it. The books assume two, the couples study assumes two, and the friend who means well keeps asking whether it is time to move on.',
      'What you need is not encouragement in general. It is what to do with the next seven days, given a spouse who has not agreed to anything, and a way to tell the difference between standing and simply waiting.',
    ],
    pipeline: [
      {
        title: 'It asks what is actually established',
        body: 'The structured response separates confirmed facts from the things you are afraid are true. Most of the weight in a standing season sits in the second list, and seeing the two apart is the first piece of relief.',
      },
      {
        title: 'It refuses to guess at your spouse',
        body: 'Important unknowns is a required field, not a hedge. It will not build you a plan on an assumption about what your husband is thinking, and it will say which unknowns would change the advice.',
      },
      {
        title: 'It gives you your own next step',
        body: 'Every turn returns one grounding action you can take in the next hour and a short ordered list after it, all of them things that depend on nobody but you.',
      },
      {
        title: 'It names what to stop doing',
        body: 'Actions to avoid is the damage-control half of the answer: the message not to send tonight, the ultimatum not to issue, the third party not to involve yet.',
      },
    ],
    returns: [
      'A situation summary in your own facts, which you can correct',
      'Confirmed facts and important unknowns, kept apart',
      'One grounding action for the next hour',
      'Ordered next steps, and actions to avoid',
      'A biblical principle with chapter and verse',
      'A prayer written for your situation, not a generic one',
    ],
    openers: [
      'My husband moved out six weeks ago and says he needs space. I do not know whether to keep texting him or go quiet.',
      'I am the only one praying for this marriage. What do I do this week that is not just waiting?',
      'Everyone is telling me to protect myself and file. How do I tell the difference between standing and being naive?',
    ],
    limits: [
      'It will not tell you your spouse is coming back. No model knows that, and a product that implies it is selling you something.',
      'It is not legal advice. Questions about filing, custody or finances need a lawyer in your state.',
      'It is not therapy and not a diagnosis. Where a case needs a person, it says so and flags the case for review rather than holding on to you.',
    ],
  },
  {
    slug: 'the-small-hours',
    title: 'The 2am hour, without a waiting room',
    category: 'standing',
    tag: 'Crisis hour, no appointment',
    summary:
      'The spiral does not keep office hours. This is what the product is for at two in the morning, and exactly where it stops and hands you a phone number.',
    icon: MoonStar,
    situation: [
      'You are awake, the house is quiet, and the thought you are having is the worst one of the day. The counsellor is on Thursday. The group is on Sunday.',
      'What you need in that hour is not a curriculum. It is something that will not panic, will not lecture, and will not leave you reading the same four sentences of advice you have read all week.',
    ],
    pipeline: [
      {
        title: 'Safety runs before the model does',
        body: 'Deterministic rules -- not the model’s judgement -- classify the message for risk first. Abuse, self-harm and immediate danger short-circuit the whole pipeline before a single word is generated.',
      },
      {
        title: 'A crisis response takes the screen',
        body: 'When the classifier fires, the conversation freezes and an emergency screen takes over with the numbers to call. It is not a notice beside a chat bubble you can keep typing past.',
      },
      {
        title: 'Otherwise it steadies the hour',
        body: 'Below that threshold you get the ordinary structured answer: one grounding action for tonight, the things not to do before morning, and a short honest read of the risk level it assigned.',
      },
      {
        title: 'It remembers in the morning',
        body: 'The night is kept with your story rather than dropped, so Thursday’s conversation does not start from nothing. Your conversations are encrypted at rest, and you can export or delete everything from your own settings page.',
      },
    ],
    returns: [
      'A risk level it will show you, not hide: low, moderate, high or urgent',
      'One thing to do in the next ten minutes',
      'The crisis screen and hotline numbers when the rules fire',
      'A record you can bring to Thursday',
    ],
    openers: [
      'I cannot sleep. I keep checking his location and I know it is making it worse.',
      'I found something on his phone two hours ago and I have not told anyone.',
      'I am not safe at home tonight.',
    ],
    limits: [
      'It is not an emergency service. If you are in immediate danger, call 911; the crisis screen gives you 988 and the National Domestic Violence Hotline on 1-800-799-7233.',
      'It will not talk you out of calling someone. The safety layer is built to end the conversation and hand you a number, which is the opposite of what an engagement-optimised product would do.',
      'It cannot assess physical safety. Only a person on the ground can.',
    ],
  },
  {
    slug: 'scripture-that-fits',
    title: 'Finding the Scripture that actually fits',
    category: 'standing',
    tag: 'Study and prayer',
    summary:
      'Not a verse-of-the-day. The passage that speaks to the situation you are actually in, with the reference attached so you can check it.',
    icon: BookOpenText,
    situation: [
      'You have been handed Jeremiah 29:11 four times this month. It is a true verse and it is not an answer to what is happening in your house.',
      'What is harder to find is the passage that fits a specific week -- a spouse who has gone quiet, a confession you have to make, a boundary you are afraid is unloving -- with the reference beside it so you are not taking anyone’s word for it.',
    ],
    pipeline: [
      {
        title: 'The Scripture vault is retrieved, not improvised',
        body: 'The relevant principle and its references are pulled from a curated vault and put into context before the answer is written, so the passage is anchored rather than recalled.',
      },
      {
        title: 'Citations have to hold',
        body: 'The vault enforces its own citations. A biblical principle with chapter and verse is a required field of every response, which means a reference you can open and read in context.',
      },
      {
        title: 'It turns the passage into this week’s work',
        body: 'Each turn carries a practical assignment -- something to do between now and the next conversation -- so study does not stay at the level of agreement.',
      },
      {
        title: 'And a prayer in your own situation',
        body: 'The personalised prayer is written from the facts of the conversation, with the names and the particulars you gave it, rather than pulled from a library of five.',
      },
    ],
    returns: [
      'A biblical principle with chapter and verse you can check',
      'The passage applied to the week you described',
      'A practical assignment to carry out of it',
      'A prayer written for your situation',
      'A journal you can keep it all in',
    ],
    openers: [
      'I keep being sent Jeremiah 29:11. What does Scripture actually say about a marriage where one person has walked out?',
      'Is it unloving to set a boundary with my wife right now? What passages speak to that?',
      'I have to confess something to my husband this week. Where do I start in Scripture?',
    ],
    limits: [
      'It is not a pastor and does not claim doctrinal authority. Your church’s teaching governs; this is a study companion, not a ruling.',
      'It will not proof-text a decision you have already made. Where the honest answer is that Scripture does not settle a practical question, it says so.',
      'Retrieval is imperfect. Open the reference, read the chapter around it, and tell it when the passage does not fit.',
    ],
  },
  {
    slug: 'after-disclosure',
    title: 'The first fortnight after a disclosure',
    category: 'couples',
    tag: 'Affair disclosed, both still here',
    summary:
      'The truth is out and neither of you knows what to do with the next two weeks. This is triage: what to decide now, what to leave alone, and what not to do while you are this raw.',
    icon: MessageSquareWarning,
    situation: [
      'An affair has been disclosed, or discovered. Both of you are still in the house. Every conversation is either a silence or an interrogation, and the questions arriving are enormous: tell the children, tell the church, leave, stay, who else knows.',
      'Almost none of those have to be answered this fortnight, and the damage in this period mostly comes from decisions taken at two in the morning.',
    ],
    pipeline: [
      {
        title: 'It sorts the fortnight from the year',
        body: 'The structured answer separates what has to be decided now from what is genuinely not this week’s question, which is most of it.',
      },
      {
        title: 'It holds the unknowns open',
        body: 'Important unknowns is a required field. In this fortnight that is the load-bearing part: it will not build a plan on a guess about intent, about what else happened, or about what your spouse will do next.',
      },
      {
        title: 'Damage control is explicit',
        body: 'Actions to avoid names the specific moves that cost people most in these two weeks -- the group chat, the confrontation of the third party, the ultimatum, the ten-hour interrogation at midnight.',
      },
      {
        title: 'It escalates rather than manages you',
        body: 'Every response carries an escalation verdict. Where the facts include safety concerns or a case needs a person, it flags the case for human review and says so, instead of answering it away.',
      },
    ],
    returns: [
      'What must be decided this fortnight, and what must not',
      'Actions to avoid, named specifically',
      'A risk level, and an escalation verdict when a person is needed',
      'Ordered next steps for each of you, separately',
      'A record of the fortnight you can take into counselling',
    ],
    openers: [
      'My wife told me last night that she has been seeing someone for a year. We are both still in the house and the children do not know.',
      'I confessed to my husband three days ago. He is asking for every detail and I do not know how much to tell him.',
      'Do we tell our pastor? Do we tell her parents? Everyone wants to know why I am not at church.',
    ],
    limits: [
      'It is not couples therapy and does not replace a counsellor. A disclosure fortnight is a reason to get a person involved, not a reason to rely on software.',
      'It will not tell either of you whether to stay. That decision is not a model’s to make and it will not pretend otherwise.',
      'It is not legal advice. If separation, finances or custody are live, a lawyer in your state is the right call.',
    ],
  },
  {
    slug: 'hard-conversation',
    title: 'Preparing for one hard conversation',
    category: 'couples',
    tag: 'Before you speak',
    summary:
      'Not the whole marriage. The conversation you have to have on Thursday night, and getting through it without undoing a month of work.',
    icon: Waypoints,
    situation: [
      'There is one conversation you keep rehearsing and postponing. Money. The in-laws. The phone. The fact that nothing has changed since the last time you raised it.',
      'You have had this conversation badly before, and you can predict the shape of it going wrong. What you want is to walk in with something steadier than your own adrenaline.',
    ],
    pipeline: [
      {
        title: 'It gets the facts straight first',
        body: 'The situation summary reflects back what it actually heard, and you correct it. Half of a bad conversation is a disagreement about what happened, and that is cheaper to find now than on Thursday.',
      },
      {
        title: 'It gives you an opening line, not a script',
        body: 'The grounding action is one concrete thing -- usually the first sentence, and the thing to do with your hands -- rather than a role-play that collapses the moment a real person answers back.',
      },
      {
        title: 'It names the moves that end it badly',
        body: 'Actions to avoid is specific to what you described: the comparison, the receipt-reading, the threat you reach for when you are frightened.',
      },
      {
        title: 'It gives you something to do afterwards',
        body: 'A practical assignment for the day after, so one conversation turns into a week of work rather than a verdict on the marriage.',
      },
    ],
    returns: [
      'A corrected summary of the facts you are working from',
      'One opening action, and what to avoid',
      'Ordered steps for during and after',
      'A prayer for before you walk in',
      'A journal entry to compare with what actually happened',
    ],
    openers: [
      'I have to tell my wife we cannot afford the house. The last time I raised money she stopped speaking to me for two days.',
      'My husband promised to block her number a month ago and has not. I need to raise it tonight without it becoming a fight.',
      'How do I ask my wife to go to counselling without it sounding like an accusation?',
    ],
    limits: [
      'It cannot predict how your spouse will react, and it will not pretend to script them.',
      'If the honest risk is that a conversation is unsafe to have alone, it says so and points you to a person rather than coaching you into the room.',
      'It is a preparation tool. It is not in the room with you, and it is not a mediator.',
    ],
  },
  {
    slug: 'rebuilding-trust',
    title: 'Rebuilding trust in weekly steps',
    category: 'couples',
    tag: 'Month three onwards',
    summary:
      'The crisis is over and the hard part has started. Structured work, week by week, with something to show for each one.',
    icon: Hourglass,
    situation: [
      'You are past the fortnight where everything was an emergency. Nobody is calling, nobody is checking, and the two of you have settled into being polite.',
      'Trust is not rebuilt by agreeing that it should be. It is rebuilt by a sequence of small, kept commitments, which is exactly the sort of thing that quietly stops happening when no one is keeping track.',
    ],
    pipeline: [
      {
        title: 'Each turn ends with work, not a feeling',
        body: 'The practical assignment is a required field of every response: one thing to do between now and the next conversation, sized to the week you described.',
      },
      {
        title: 'The journal is the evidence',
        body: 'Entries are yours and kept encrypted at rest. Over a quarter they become the thing you can actually point at when one of you says nothing has changed.',
      },
      {
        title: 'Milestones mark the real ones',
        body: 'The product tracks restoration milestones rather than streaks. The goal is not to use it every day; it is to be able to see what held.',
      },
      {
        title: 'It keeps naming the regressions',
        body: 'Actions to avoid stays on every response, because month four is where the old pattern comes back wearing the clothes of a reasonable request.',
      },
    ],
    returns: [
      'A weekly practical assignment',
      'Ordered next steps that are smaller than they were in month one',
      'Milestones you can see, and a journal you own',
      'A biblical principle with chapter and verse for each stretch',
    ],
    openers: [
      'It has been four months since we started counselling. We are polite and nothing is moving. What do we do this week?',
      'We keep agreeing to be more honest and then nothing changes. Give me something concrete for the next seven days.',
      'How do I stop checking my wife’s phone without pretending I am not still frightened?',
    ],
    limits: [
      'It does not verify anything either of you tells it, and it is not a monitoring tool for a spouse.',
      'It will not score your marriage or hand you a trust percentage. Those numbers would be invented.',
      'Progress is not linear and it will not tell you it is.',
    ],
  },
  {
    slug: 'pastoral-triage',
    title: 'Triaging more couples than your staff can see',
    category: 'church',
    tag: 'Pastors and care teams',
    summary:
      'Nine couples asked for help this month and you have two counselling slots a week. Triage with a queue, a brief, and an audit trail.',
    icon: Church,
    situation: [
      'Requests for marriage help arrive faster than your rota can absorb them, and the triage is currently being done in your head, on a Sunday, from memory.',
      'The cost is not only time. It is that the case which needed you first is not reliably the one that reached you first.',
    ],
    pipeline: [
      {
        title: 'Every response carries an escalation verdict',
        body: 'The model does not decide whether a case is urgent on its own: deterministic safety rules classify risk, and cases that cross the line are flagged for human review rather than answered.',
      },
      {
        title: 'Flagged cases land in a queue your team works',
        body: 'The review queue is worked by church staff, not only administrators: claiming, answering and closing a case are staff actions, and a supervisor role is required to release one.',
      },
      {
        title: 'The brief is pseudonymous until it needs not to be',
        body: 'Your team triages from a case brief that carries the facts and the risk, not the identity. Revealing a person’s name is a separate, rate-limited action that writes an append-only record of who looked and why.',
      },
      {
        title: 'The doctrinal profile is yours',
        body: 'A church sets its own doctrinal profile, so what the assistant says between appointments does not cut against what is taught from your pulpit.',
      },
    ],
    returns: [
      'A prioritised queue of flagged cases',
      'A pseudonymous case brief per case: facts, unknowns, risk, history',
      'An append-only log of every identity reveal',
      'Church-level briefings on the care load, without reading anyone’s conversation',
    ],
    openers: [
      'We have nine couples waiting and two slots a week. How do we decide who we see first?',
      'What does my care team actually see when the assistant flags a case?',
      'Can we set what the assistant teaches so it matches what we preach?',
    ],
    limits: [
      'It does not replace a pastor and does not make pastoral decisions. The queue exists to get the right case in front of a person sooner.',
      'Staff do not get to browse conversations. Access is to the brief, and a name costs a logged, rate-limited reveal.',
      'Nothing here is a clinical assessment. Care from a licensed clinician runs in its own lane under the Notice of Privacy Practices.',
    ],
  },
  {
    slug: 'congregation-wide-care',
    title: 'Offering care to a whole congregation',
    category: 'church',
    tag: 'Ministry and multi-site',
    summary:
      'Marriage care for everyone in the pews, between the four appointments a year you can actually staff — with escalation paths that keep a person in the loop.',
    icon: UserRoundSearch,
    situation: [
      'You can run a marriage conference. You cannot sit with three hundred couples, and the people in the worst week of their marriage are rarely the ones who put their hand up at the conference.',
      'What a congregation needs is something reachable at the hour the trouble happens, that knows when to stop and fetch one of your people.',
    ],
    pipeline: [
      {
        title: 'Access is congregation-wide, not per-appointment',
        body: 'Church plans put the assistant in front of everyone who needs it, rather than rationing it to the couples who already reached the front of the queue.',
      },
      {
        title: 'Escalation is designed in, not bolted on',
        body: 'The product is built to hand off. Every response carries an escalation verdict, and the cases that need a person are routed to your team rather than retained.',
      },
      {
        title: 'Groups and studies keep the cohort together',
        body: 'Group spaces and the readings library let a cohort work the same material between gatherings, with the group directory on the main site for the ones you run publicly.',
      },
      {
        title: 'You see the load, not the conversations',
        body: 'Church briefings report on the care load in aggregate. Your leadership gets to see the shape of the need; nobody gets to read a member’s conversation because they hold a title.',
      },
    ],
    returns: [
      'Congregation-wide access on a church plan',
      'Escalation routed to your own care team',
      'Group spaces and a shared readings library',
      'Aggregate briefings for leadership',
    ],
    openers: [
      'We are a 300-person church with one part-time counsellor. What would this look like for us?',
      'What would our elders be able to see, and what would they not?',
      'We run a six-week marriage course twice a year. Can this hold people in between?',
    ],
    limits: [
      'It is not a substitute for a care team. A church with no one to escalate to is a church with no escalation path.',
      'Leadership visibility is aggregate by design, and that is not configurable upward.',
      'Clinical care is a separate lane with separate paperwork. The Notice of Privacy Practices covers it; this does not.',
    ],
  },
  {
    slug: 'between-sessions',
    title: 'Holding a client between sessions',
    category: 'practitioners',
    tag: 'Counsellors and coaches',
    summary:
      'A fortnightly cadence that stops feeling like a fortnight of silence — aligned to your framework, escalating to you rather than around you.',
    icon: Stethoscope,
    situation: [
      'You see a couple every other Thursday. The week that decides whether anything you said holds is the one you are not in the room for.',
      'The alternative they currently reach for is a general-purpose chatbot with no safety layer, no citations and no idea what you told them last week.',
    ],
    pipeline: [
      {
        title: 'Safety rules run before the model, every turn',
        body: 'Risk classification is deterministic and happens first. A fluent answer never outranks a safe one, and the crisis path takes the screen rather than appearing as a footnote.',
      },
      {
        title: 'Structured output, not a paragraph',
        body: 'Each turn returns the same schema: facts, unknowns, risk level, grounding action, next steps, actions to avoid, principle, assignment, prayer. It is readable in the ninety seconds before a session.',
      },
      {
        title: 'Assignments are between-session work',
        body: 'The practical assignment field is exactly the thing that usually evaporates between appointments, written down and carried forward.',
      },
      {
        title: 'It escalates to a person',
        body: 'Where a case crosses the line it is flagged for human review rather than managed in-product. The design goal is to hand off, not to hold on.',
      },
    ],
    returns: [
      'A structured record of the fortnight your client can bring in',
      'Between-session assignments, kept',
      'A risk level and an escalation verdict per turn',
      'Alignment to your framework rather than a generic one',
    ],
    openers: [
      'I see couples fortnightly. What would my clients be doing with this in between?',
      'What exactly does the safety layer do before the model answers?',
      'Can I see what my client worked on between sessions?',
    ],
    limits: [
      'Structured notes handed back to you are planned and are not built yet. Today your client brings their own record; nothing is written to you automatically.',
      'It is not supervision, not a diagnosis, and not a clinical record. Clinical care on MyVow runs in its own lane under the Notice of Privacy Practices.',
      'Your client’s conversations are theirs. There is no practitioner view that reads them without the client handing them over.',
    ],
    planned:
      'Session notes written back to the practitioner are planned and not built. Everything else on this page exists today.',
  },
]

/**
 * A use case by slug, for the `[slug]` route.
 *
 * Named `findUseCase` rather than `useCaseBySlug`: a `use`-prefixed export is
 * a React hook as far as eslint's rules-of-hooks is concerned, and calling one
 * from an async `generateMetadata` is an error. The domain word collides with
 * the framework's, so the domain word moves.
 */
export function findUseCase(slug: string): UseCase | undefined {
  return USE_CASES.find((useCase) => useCase.slug === slug)
}

/** The category record a use case belongs to. Never undefined: ids are typed. */
export function categoryOf(useCase: UseCase): UseCaseCategory {
  return USE_CASE_CATEGORIES.find((category) => category.id === useCase.category)!
}

/** The cards for the index page, grouped in category order. */
export function groupUseCasesByCategory(): { category: UseCaseCategory; useCases: UseCase[] }[] {
  return USE_CASE_CATEGORIES.map((category) => ({
    category,
    useCases: USE_CASES.filter((useCase) => useCase.category === category.id),
  }))
}

/**
 * Up to three further use cases to read, nearest first: same audience before
 * the rest. A page with no related links is a dead end, and hand-maintaining
 * nine lists of three is how those lists go stale.
 */
export function relatedUseCases(useCase: UseCase, limit = 3): UseCase[] {
  const others = USE_CASES.filter((candidate) => candidate.slug !== useCase.slug)
  const sameAudience = others.filter((candidate) => candidate.category === useCase.category)
  const rest = others.filter((candidate) => candidate.category !== useCase.category)
  return [...sameAudience, ...rest].slice(0, limit)
}
