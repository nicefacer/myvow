import { readFile, stat } from 'fs/promises'
import path from 'path'

/**
 * The register of work MyVow has written down but not yet decided or built,
 * and the one place a new planning document is added.
 *
 * It is a list in code, not a table, for the same reason the admin-page
 * registry is: whether a document is safe to hand out, and what a reader
 * should understand before opening it, is a judgement that wants a reviewed
 * diff. Adding a row here is the whole job -- the page renders from it and the
 * download route serves only what it names.
 *
 * Two consequences of that last point are deliberate:
 *
 *  - The files live in docs/to-do-next/, NOT in public/. Everything under
 *    public/ is served to anyone who guesses the URL, and these are internal
 *    strategy drafts carrying proposed prices, unvalidated claims and an SEO
 *    plan. They are served instead by an admin-gated route.
 *  - A download is looked up by slug in this list, so `file` is never taken
 *    from the request. There is no path for a crafted slug to read a file this
 *    list does not name.
 */

export type PlannedWorkStatus = 'RESEARCH' | 'PROPOSAL' | 'DRAFT'

export interface PlannedWorkDoc {
  /** URL segment, and the key the download route looks up. */
  slug: string
  title: string
  /** The small label above the title: which part of the business this is. */
  kicker: string
  status: PlannedWorkStatus
  /** The date on the document itself, not the date it was added here. */
  dated: string
  /** What the document is, in one or two sentences. */
  summary: string
  /**
   * What it would commit us to. The point of saying this on the card is that a
   * reader can tell whether they are opening a decision or a reference before
   * they spend twenty minutes in it.
   */
  decides: string
  /** The first thing to do with it, so the page is a queue and not a shelf. */
  nextStep: string
  /** What is inside, enough to tell whether the answer is in there. */
  contents: readonly string[]
  /** Filename inside docs/to-do-next/. Never read from a request. */
  file: string
  /** What the browser saves it as. */
  downloadName: string
}

/** Where the documents live. Outside public/ on purpose -- see above. */
export const TO_DO_NEXT_DIR = path.join(process.cwd(), 'docs', 'to-do-next')

/**
 * Nearest action first: the training-data research and its runbook are what
 * the model work needs now, the playbook is work for this month, the content
 * research is the quarter, the reels playbook is deliberately for later, the
 * doctors marketplace waits on counsel, and Phase 3 is the year and is not
 * approved. The page renders in this order, so the row at the top is the one
 * being worked.
 */
export const PLANNED_WORK: readonly PlannedWorkDoc[] = [
  {
    slug: 'chatrestore-training-data-research',
    title: 'ChatRestore Training Data Research',
    kicker: 'ChatRestore · Model training',
    status: 'RESEARCH',
    dated: '1 November 2026',
    summary:
      'Where the data for each of the six training stages comes from, now that the base model is Qwen3.6-35B-A3B. Named datasets with links and the licence each card states, stage by stage, from the open-source Bible through humanisation to safety hardening.',
    decides:
      'Nothing is committed, but it decides what we would pull first and what we must not touch. It names the open-source Bible corpora that need no partnership, the counselling sets that are non-commercial or carry real names, and the two gaps nothing public fills: real marriage-counselling transcripts, and domestic-abuse disclosure.',
    nextStep:
      'Pick the stage-01 Bible corpus (the World English Bible, to match the Scripture Vault) and pull it, since nothing in that stage waits on a licence conversation. In parallel, email the AnnoMI authors for a written licence and run the de-identification pass design before any counselling corpus is downloaded.',
    contents: [
      'Stage 01: public-domain Bible corpora and commentary, with what each card claims about its licence',
      'Stage 02: the counselling and pastoral sets, and which ones are non-commercial, unlicensed or carry PII',
      'Stage 03: permissively licensed human-written instruction data, and the CC BY-NC traps',
      'Stage 04: humanisation -- HC3, RAID and why the 99.5% has to be measured by blind human raters, not a detector',
      'Stage 05 and 06: preference data, and the crisis and red-team benchmarks including DistressBench',
      'Where to look beyond Hugging Face, and six rules to carry into every pull',
    ],
    file: 'chatrestore-training-data-research.md',
    downloadName: 'ChatRestore-Training-Data-Research.md',
  },
  {
    slug: 'chatrestore-training-runbook',
    title: 'ChatRestore Training Runbook',
    kicker: 'ChatRestore · Model training',
    status: 'DRAFT',
    dated: '6 November 2026',
    summary:
      'The step-by-step companion to the data research: how to gather the corpora, train stages 01 to 03 on Kaggle for free, and serve the adapter on RunPod behind the existing app, under a $50 cap. It also maps the ten ChatRestore behaviours the owner set to the layer that delivers each one.',
    decides:
      'The tooling (Transformers, PEFT, TRL and bitsandbytes on Kaggle; vLLM on RunPod), the LoRA target set (attention plus the shared expert, about 77M parameters, not every expert), and that switching inference to RunPod is a change of environment variables, not code. It names a go/no-go smoke test for whether the 35B model runs on Kaggle at all, with a paid fallback.',
    nextStep:
      'Do Phase 0 and Phase 1 (accounts, then the licence manifest and permission emails), and start the counsellor-written stage 03 exemplars in week one, because they are the slowest part and nothing downloadable replaces them.',
    contents: [
      'What this run can and cannot deliver, stage by stage, and the budget',
      'Facts from the model config and this repository that shape every step',
      'Gathering and de-identifying the data, with code for a Kaggle CPU notebook',
      'The 35B smoke test, pass criteria and the RunPod fallback',
      'Training stages 01 to 03 as one adapter, resumable across Kaggle sessions',
      'Evaluation, serving on RunPod, and the BAA check before real members use it',
      'The ChatRestore behaviour contract: each must-have behaviour, where it lives and how it is measured',
    ],
    file: 'chatrestore-training-runbook.md',
    downloadName: 'ChatRestore-Training-Runbook.md',
  },
  {
    slug: 'myvow-first-paid-customers-playbook',
    title: 'First Paid Customers Playbook',
    kicker: 'Go-to-market · First 30 days',
    status: 'DRAFT',
    dated: '31 October 2026',
    summary:
      'How to get the first paying customers with no ad budget: sign 15–25 Christian counsellors and pastoral coaches, then 3–5 founding churches (Nigerian-diaspora and Black Protestant first), and let their leaders bring women in. Free sources, outreach scripts, objection answers and a day-by-day first month.',
    decides:
      'The order we sell in — counsellors first because joining costs them nothing, churches second because they bring women in groups, women last and only through people they already trust. It also names four things to fix before contacting anyone, because prospects will check the site: the prices that disagree across the code, the homepage testimonial written before there were any users, the ambassador rewards we may not be able to fund, and a deployment that has never been tested end to end.',
    nextStep:
      'Make the four fixes in section one, deploy, and run one real end-to-end test (sign-up, ChatRestore, Stripe checkout, counsellor application, payout). Then build the 150-name list before sending a single message.',
    contents: [
      'What can actually be sold today, per buyer, with what the code gives them and whether it is ready',
      'Who to approach in which order, with what each segment says yes to',
      'Where to find them for free: counsellors, diaspora and Black Protestant churches, and stander ministries',
      'Outreach scripts — counsellor email, ministry lead, podcast partnership, group admin — and honest answers to the hard objections',
      'A follow-up cadence and a first-30-days plan with targets: 150 messages, 20 briefings, 15 applications, 3 church pilots',
      'Two lines not to cross: no cold-messaging women in distress inside support groups, and biblical-counselling networks are not the first call',
    ],
    file: 'myvow-first-paid-customers-playbook.md',
    downloadName: 'MyVow-First-Paid-Customers-Playbook.md',
  },
  {
    slug: 'myvow-launch-sales-and-pricing',
    title: 'Launch Sales Templates, Pricing Review and Break-Even',
    kicker: 'Go-to-market · Launch',
    status: 'PROPOSAL',
    dated: '11 November 2026',
    summary:
      'The exact words to turn a free member into a paying one and to move a coach’s practice onto Matrimony+, set against what competitors charge and where the market is heading to 2027. It reviews every price against what the code enforces, works out break-even, and gives the route to the first paying customer.',
    decides:
      'Whether to change the price list before launch. It recommends removing or building the paid features the code does not enforce, adding annual plans, a trial and promotion codes, a daily ceiling on free messages, and a lower fee for clients a coach brings with them. Each of those is an owner decision; nothing has been changed.',
    nextStep:
      'Decide the seven findings in section 2 before launch day, starting with the paid features that are advertised but not enforced, then run the three first-customer routes in section 4 in the week after launch.',
    contents: [
      'Competitors and their prices, and the market to 2027, with sources to re-check',
      'Pricing review: what each plan promises against what the code enforces, and seven findings',
      'Break-even: what one customer leaves each month, how many cover $500 to $2,000, and a month-by-month projection',
      'Three routes to the first paying customer',
      'Free-to-paid templates: the cap screen, a five-email sequence, a WhatsApp founding offer and objections',
      'Coach templates: first email, 20-minute demo, migration offer, client message, follow-ups and objections',
    ],
    file: 'myvow-launch-sales-and-pricing.md',
    downloadName: 'MyVow-Launch-Sales-and-Pricing.md',
  },
  {
    slug: 'chatrestore-app-300k-growth-plan',
    title: 'ChatRestore App: 300,000 Downloads Without Paid Ads',
    kicker: 'Growth · Mobile app',
    status: 'PROPOSAL',
    dated: '11 November 2026',
    summary:
      'A twelve-month plan for the ChatRestore mobile app to reach 300,000 combined App Store and Google Play downloads with no paid advertising, and to turn 2.5% to 4% of them into subscribers. It says plainly where the target is a stretch and what has to be true for it to hold.',
    decides:
      'How the app is built for growth before it ships: an onboarding quiz, a seven-day trial, an annual plan shown first, regional prices and built-in sharing. It also commits a daily short-video routine and a church roll-out, and widens the audience beyond the US for volume.',
    nextStep:
      'Agree the five app requirements in the "what the app must do" section with whoever builds the app, then start the short-video routine now on the web product so the formats are proven before the app launches.',
    contents: [
      'The honest starting point: what makes 300,000 hard and where the volume has to come from',
      'Downloads by quarter and by channel, and subscribers by region',
      'Six channels with templates: short video, store search, churches, in-app sharing, web and ambassadors',
      'The conversion funnel to hit, the paywall wording and the messages that bring people back',
      'A weekly routine, milestones, and when to change course',
    ],
    file: 'chatrestore-app-300k-growth-plan.md',
    downloadName: 'ChatRestore-App-300k-Growth-Plan.md',
  },
  {
    slug: 'myvow-directory-submissions',
    title: '150 Directories to Submit MyVow To',
    kicker: 'Growth · Get found',
    status: 'DRAFT',
    dated: '9 November 2026',
    summary:
      'The 150 directories worth listing MyVow in, grouped by what each does for us: search engines, Christian and faith directories, counselling directories for our coaches, AI tool directories for ChatRestore, launch sites, business citations, podcast platforms, app stores and Q&A sites. Each has how to submit, cost and a priority.',
    decides:
      'Which ten go first (the get-found checklist box), and three rules: no map listings at the Dover registered-agent address because Google suspends virtual offices, one identical listing everywhere, and no paid blast services or written reviews.',
    nextStep:
      'Build the listing pack in the document, set GOOGLE_SITE_VERIFICATION, BING_SITE_VERIFICATION and INDEXNOW_KEY, then do the first ten in one sitting and record each in the tracker.',
    contents: [
      'The first ten, in order',
      'The listing pack: one name, description, URL and image set to copy into every listing',
      'Step by step for manual submission, and what can be automated (IndexNow, RSS, data aggregators, browser-assisted forms)',
      'All 150 with where, how, cost, priority and notes, in nine groups',
      'The rows on hold and why, so nobody lists the registered-agent address on a map',
    ],
    file: 'myvow-directory-submissions.md',
    downloadName: 'MyVow-Directory-Submissions.md',
  },
  {
    slug: 'myvow-keywords-and-questions',
    title: '50 Keywords and 50 Questions to Rank For',
    kicker: 'Growth · SEO and content',
    status: 'RESEARCH',
    dated: '9 November 2026',
    summary:
      'Fifty keywords and fifty questions our would-be members, counsellors and churches search for, each with live US search volume and difficulty pulled on 9 November 2026, ranked from easiest to hardest to rank for and mapped to the MyVow feature that answers it. Every question is planned as one article and one video.',
    decides:
      'The one real keyword for the homepage (christian marriage counseling: 9,900 searches a month, difficulty 5) and the publishing order: seventeen quick wins first, then the build tier, then the long game that needs backlinks. It also lists five tempting keywords we should not chase and why.',
    nextStep:
      'Connect Google Search Console to the OpenSEO project, then schedule rows 1 to 17 of both tables as the first four months of one-post-a-week, each with its short video.',
    contents: [
      'How the list was built and how to read a difficulty of 0',
      'The one real keyword and why',
      'Top 50 keywords, easiest to hardest, with volume, difficulty, tier and the page that sells',
      'Top 50 questions for articles and videos, with the safety rule for the stay-or-leave questions',
      'Rules every article follows, including answer-first openings for AI search',
    ],
    file: 'myvow-keywords-and-questions.md',
    downloadName: 'MyVow-Keywords-and-Questions.md',
  },
  {
    slug: 'myvow-pillar-content',
    title: 'Pillar Content Research',
    kicker: 'Growth · SEO and content',
    status: 'RESEARCH',
    dated: '31 October 2026',
    summary:
      'Thirty researched problems — ten each for women seeking help, counsellors and churches — each with the evidence behind it, the MyVow feature that answers it and the article title that would rank for it. They collapse into six pillar hubs with a publishing order.',
    decides:
      'What we write and in what order. It proposes publishing the counsellor hub first so the marketplace has coaches before the demand-side traffic arrives, then the women’s hubs, then the church playbook.',
    nextStep:
      'Check search volume and difficulty for each bold target phrase in an SEO tool before writing — the phrases come from the research, not from measured volumes — and re-open every cited source before quoting it in a published article.',
    contents: [
      'Ten problems and sources for women seeking help for their marriage',
      'Ten for counsellors and coaches, led by client acquisition and private pay',
      'Ten for churches and pastors, including the 2015 Lifeway figures and how to label them',
      'The six-hub pillar map, with which cluster posts hang off each hub',
      'A fourteen-week publishing order and the rules every article follows, including the safety note on crisis pages',
    ],
    file: 'myvow-pillar-content.md',
    downloadName: 'MyVow-Pillar-Content-Research.md',
  },
  {
    slug: 'restore-viral-reels-playbook',
    title: 'Restore Viral Reels Playbook',
    kicker: 'Growth · Social and reels',
    status: 'PROPOSAL',
    dated: '7 November 2026',
    summary:
      'The hundred most-documented viral counselling and marriage videos, grouped by the six formats they collapse into, each row carrying the reach its press report gave it and the MyVow reel it could become. It ends in a repackaging map and the first twelve reels to shoot.',
    decides:
      'Nothing yet, and nothing starts this month. It proposes which product owns which format — Restore takes tests and named patterns, the marketplace takes expert lists and hope payoffs, the community takes storytime and healing — and that every format is rebuilt with our own hosts rather than reposted. It also proposes a ceiling of one hot take a week, always answered by a counsellor.',
    nextStep:
      'Nothing until the organic hooks are worth paying for; this is work for later. When it starts: pick the two marketplace counsellors who would host reels 2, 5, 9 and 12, and confirm Restore’s crisis routing is live before reel 10 ships, because that one sells the AI-as-therapist angle.',
    contents: [
      'The hundred videos in six groups, each row linking the press report its reach figure comes from',
      'Why they travelled: tests and reveals, named patterns, storytime from pain, expert lists, hope payoffs, hot takes',
      'The repackaging map — two formats per product, one call to action per reel',
      'The first twelve reels to shoot, with the opening line, the source video and the lead platform',
      'Guardrails: recreate rather than repost, written consent for real stories, crisis-safe captions, never the words “AI therapy”',
    ],
    file: 'restore-viral-reels-playbook.md',
    downloadName: 'Restore-Viral-Reels-Playbook.md',
  },
  {
    slug: 'doctors-marketplace',
    title: 'Doctors Marketplace',
    kicker: 'ChatRestore · Handoffs',
    status: 'PROPOSAL',
    dated: '6 November 2026',
    summary:
      'A third kind of person ChatRestore can hand a member to, after pastors and counsellor-coaches: certified medical doctors, mostly psychiatrists, for members who need medical attention, including those who do not yet realise they do. ChatRestore only opens the door; the doctor diagnoses.',
    decides:
      'Nothing yet. It would commit us to verifying medical licences, a BAA with every doctor, and a structure that survives corporate-practice-of-medicine and fee-splitting rules -- the existing marketplace fee model may not be lawful for doctors as it stands. It weighs a telepsychiatry referral partnership as a cheaper first version.',
    nextStep:
      'Take corporate practice of medicine, fee-splitting and prescribing to healthcare counsel, and in parallel price one or two telepsychiatry referral partnerships, before any design or code.',
    contents: [
      'The handoff ladder: ChatRestore, then a pastor, a counsellor-coach or a doctor, always with consent',
      'What already exists in the code for it, including the medical_doctor handoff kind the server refuses today',
      'The line it must not cross: noticing that a doctor should look at something is not diagnosing it',
      'Seven legal and clinical questions to settle first, from licensure to prescribing',
      'A cheaper first version: a consented referral to a licensed telepsychiatry provider',
    ],
    file: 'doctors-marketplace.md',
    downloadName: 'MyVow-Doctors-Marketplace.md',
  },
  {
    slug: 'myvow-phase-3',
    title: 'Phase 3: The Global Counsellor Operating System',
    kicker: 'Product strategy · Phase 3',
    status: 'PROPOSAL',
    dated: '1 November 2026',
    summary:
      'The full Phase 3 blueprint: turning MyVow from a marketplace a counsellor can sell through into the platform they run their whole practice on. Five suites, detailed requirements for each, a data model, a six-phase delivery plan and the decisions that have to be made before any of it starts.',
    decides:
      'Nothing yet. Everything in it beyond the existing product is a proposal -- prices, models, policies and sequencing -- and section 18 lists the decisions that need a named owner’s approval. Statements about what is already built are carried forward from the source plan and have not been audited against this repository.',
    nextStep:
      'Walk section 18 (open decisions) and section 19 (the P0 checklist) with product, clinical/safeguarding, legal and commercial owners, and audit section 3 against the live code before anyone quotes it as the baseline.',
    contents: [
      'Suites A–E: Practice OS, Growth Engine, Trust & Professional Development, Church & Organisation, Healing & Empowerment',
      'Requirement detail per suite, from intake and consent through notes, care plans, billing and referrals',
      'Global readiness: country launch framework, cross-border eligibility, privacy, minors, accessibility, localisation',
      'Proposed coach plans, revenue streams and unit economics (section 11)',
      'Data model additions, delivery phases 0–5 and a slice map (sections 13 and 16)',
      'Risks, open decisions, the P0/P1/P2 checklist and a recommended MVP (sections 17–20)',
    ],
    file: 'myvow-phase-3.md',
    downloadName: 'MyVow-Phase-3-Counsellor-Operating-System.md',
  },
]

export function findPlannedWork(slug: string): PlannedWorkDoc | undefined {
  return PLANNED_WORK.find((doc) => doc.slug === slug)
}

/**
 * Read a document for download. The caller has already authorised the request;
 * this only resolves a slug the list names to the bytes on disk.
 */
export async function readPlannedWork(doc: PlannedWorkDoc): Promise<Buffer> {
  return readFile(path.join(TO_DO_NEXT_DIR, doc.file))
}

export interface PlannedWorkSize {
  /** Rounded to whole kilobytes -- a size cue, not a measurement. */
  kilobytes: number
  words: number
}

/**
 * Size and length for the card, so the reader knows whether this is a ten
 * minute read or an afternoon. Returns null when the file is missing rather
 * than throwing: a row whose file has not landed yet should still render, with
 * its download disabled, instead of taking the whole page down.
 */
export async function plannedWorkSize(doc: PlannedWorkDoc): Promise<PlannedWorkSize | null> {
  const file = path.join(TO_DO_NEXT_DIR, doc.file)
  try {
    const [info, text] = await Promise.all([stat(file), readFile(file, 'utf8')])
    return {
      kilobytes: Math.max(1, Math.round(info.size / 1024)),
      words: text.split(/\s+/).filter(Boolean).length,
    }
  } catch {
    return null
  }
}
