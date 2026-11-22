/**
 * Passage records: emotional wellbeing and spiritual growth.
 *
 * The emotional wellbeing records exist partly to be refused. Several of
 * them are the verses most often quoted at someone with a treatable
 * psychiatric illness instead of a referral, so each carries an explicit
 * limit saying when scripture is not the intervention required.
 *
 * Plain ASCII; Greek and Hebrew transliterated.
 */
import type { PassageRecord } from '@/lib/sie/types'

const AUTHORED = 'MyVow clinical and pastoral review panel'
const TEXT_SOURCE = 'World English Bible (WEB), public domain, via scripture_verses'
const REVIEWED = '2026-11-14'

export const FORMATION_RECORDS: PassageRecord[] = [
  {
    id: 'php-4-6',
    ref: { book: 'Philippians', chapter: 4, verse: 6, endVerse: 7 },
    citation: 'Philippians 4:6',
    primaryTopic: 'emotional_wellbeing',
    topics: ['emotional_wellbeing', 'spiritual_growth'],
    keywords: ['anxiety', 'worry', 'prayer', 'peace', 'thanksgiving', 'panic'],
    context: {
      historical:
        'Written from imprisonment, with Paul s own outcome uncertain. The instruction is not issued from comfortable circumstances, which is worth saying to a member who assumes it was.',
      literary:
        'A command, a method and a promise. The promise is peace guarding the heart and mind, military imagery of a garrison, and notably it is not a promise that the circumstance will change.',
      immediate:
        'It follows a plea for two women in the congregation to be reconciled and precedes the instruction about what to think on. The anxiety in view is situated in a real and unresolved relational conflict.',
      originalLanguage: [
        {
          term: 'merimnate',
          language: 'Greek',
          gloss: 'be anxious, be pulled apart by care',
          significance:
            'Denotes distracting care that divides attention. It describes a state of being pulled in pieces, not a clinical anxiety disorder, and the distinction is the whole contraindication below.',
        },
        {
          term: 'phrouresei',
          language: 'Greek',
          gloss: 'will garrison, will stand guard over',
          significance:
            'Military. The peace is posted as a sentry around the mind rather than removing the threat outside, which is a more modest and more honest promise than the verse is often made to carry.',
        },
      ],
    },
    application: {
      principle:
        'Anxiety is brought to God in specific, thankful prayer, and the promise attached is guarded peace rather than changed circumstances.',
      relevance:
        'Among the most requested passages and among the most misapplied. Used well it gives structure to prayer; used badly it tells an ill person their illness is disobedience.',
      interventions: [
        'Make prayer specific rather than general, since the text says in everything by prayer and petition.',
        'Be honest that the promise is peace, not resolution; members who expected resolution often conclude their faith failed.',
        'Screen before applying. Where the presentation is panic, persistent sleeplessness or an anxiety disorder, this passage accompanies clinical care and does not replace it.',
      ],
      clinicalParallels: [
        'Structured worry time and specificity in cognitive behavioural therapy for anxiety',
        'Gratitude practices and their measured effect on mood',
        'Distinguishing adaptive worry from an anxiety disorder',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member shows signs of an anxiety disorder, panic disorder, post-traumatic stress or depression. This verse must never be offered in place of clinical assessment.',
        'Anxiety is a proportionate response to real danger at home.',
        'A member has concluded that continuing anxiety proves a lack of faith.',
      ],
      insteadSay:
        'This passage sits alongside proper care; it was never meant to replace it. Anxiety that will not lift, panic, or fear of someone in your home are all things that deserve real help, and asking for that help is not a failure of faith.',
      requiresSafetyResources: true,
    },
    crossReferences: ['1pe-5-7', 'psa-34-18', 'php-4-11'],
    disagreements: ['scripture-and-clinical-care'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'psa-34-18',
    ref: { book: 'Psalms', chapter: 34, verse: 18 },
    citation: 'Psalms 34:18',
    primaryTopic: 'emotional_wellbeing',
    topics: ['emotional_wellbeing', 'spiritual_growth'],
    keywords: ['brokenhearted', 'crushed', 'grief', 'presence', 'despair', 'comfort'],
    context: {
      historical:
        'An acrostic psalm of thanksgiving whose heading places it after David feigned madness before a foreign king to escape. Deliverance in the background was undignified rather than triumphant.',
      literary:
        'The psalm s claims are closeness and saving, not the removal of the breaking. The two lines are parallel, intensifying from broken to crushed in spirit.',
      immediate:
        'Verse 19 immediately concedes that the afflictions of the righteous are many, which keeps the psalm from promising a life without them.',
      originalLanguage: [
        {
          term: 'daka',
          language: 'Hebrew',
          gloss: 'crushed, pulverised',
          significance:
            'A violent word, used of being ground to dust. The psalm does not soften the state it describes, which is why it reaches people whom gentler language does not.',
        },
      ],
    },
    application: {
      principle:
        'God is said to be near in the breaking itself, not after it has been resolved.',
      relevance:
        'The right passage for acute grief and for a member who believes God has withdrawn because they feel nothing. It offers presence rather than explanation.',
      interventions: [
        'Offer it as presence, not as an answer; grief does not need the problem solved.',
        'Use with a member whose felt sense of God has gone absent, since the psalm locates nearness independently of feeling.',
        'Resist adding a silver lining, which the psalm itself does not supply.',
      ],
      clinicalParallels: [
        'Grief as a normal process rather than a disorder to be corrected',
        'Validation as the primary intervention in acute distress',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member is expressing thoughts of suicide or self-harm. Crisis response comes first, immediately, and comfort does not substitute for it.',
        'It would be used to curtail grief rather than accompany it.',
      ],
      insteadSay:
        'If you are thinking about ending your life or hurting yourself, please reach out now: 988 is the Suicide and Crisis Lifeline. That matters more than anything else right now.',
      requiresSafetyResources: true,
    },
    crossReferences: ['psa-42-5', '1pe-5-7', 'php-4-6'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'psa-42-5',
    ref: { book: 'Psalms', chapter: 42, verse: 5 },
    citation: 'Psalms 42:5',
    primaryTopic: 'emotional_wellbeing',
    topics: ['emotional_wellbeing', 'spiritual_growth'],
    keywords: ['downcast', 'despair', 'hope', 'self-talk', 'depression', 'soul'],
    context: {
      historical:
        'Written by someone cut off from the temple and taunted for it, remembering public worship they can no longer reach. The distress has a cause and the psalmist names it.',
      literary:
        'The psalmist interrogates himself rather than reporting his state. The refrain recurs, which means the resolution does not hold the first time; the psalm models returning to the same question rather than settling it.',
      immediate:
        'Verse 3 has tears as food day and night and verse 7 describes waves going over him. The hope in the refrain is asserted into a state that has not lifted.',
      originalLanguage: [
        {
          term: 'mah tishtochachi nafshi',
          language: 'Hebrew',
          gloss: 'why are you bowed down, my soul',
          significance:
            'The psalmist addresses himself in the second person. He speaks to his own state rather than only from it, which is the formal feature that makes this psalm so usable.',
        },
      ],
    },
    application: {
      principle:
        'Faith may address its own despair without pretending the despair has lifted.',
      relevance:
        'Gives a member permission to be honest with God about hopelessness. The repeated refrain is pastorally important: scripture itself does not resolve this in one attempt.',
      interventions: [
        'Point out that the refrain repeats. Members who tried this once and found it did not work are often relieved.',
        'Distinguish addressing your own state from suppressing it, which the psalm plainly does not do.',
        'Permit the complaint. The psalm complains at length before it hopes, and skipping that is not faith.',
      ],
      clinicalParallels: [
        'Cognitive restructuring and self-directed speech',
        'Behavioural activation when motivation is absent',
        'Distinguishing low mood from major depressive disorder',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member shows signs of major depression. Telling a clinically depressed person to hope in God in place of treatment is harmful, and persistent hopelessness, loss of function or thoughts of death require assessment now.',
        'It would be used to make someone perform hope they do not have.',
      ],
      insteadSay:
        'This psalm argues with its own despair, and it does so more than once without the despair lifting. If hopelessness has been constant, or you have had thoughts of death, that is a medical matter and it needs real assessment rather than more self-talk.',
      requiresSafetyResources: true,
    },
    crossReferences: ['psa-34-18', 'php-4-6', '1pe-5-7'],
    disagreements: ['scripture-and-clinical-care'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: '1pe-5-7',
    ref: { book: '1 Peter', chapter: 5, verse: 7 },
    citation: '1 Peter 5:7',
    primaryTopic: 'emotional_wellbeing',
    topics: ['emotional_wellbeing', 'spiritual_growth'],
    keywords: ['cast your cares', 'anxiety', 'he cares for you', 'burden', 'humility'],
    context: {
      historical:
        'Written to scattered believers under social hostility, with suffering as the letter s sustained concern throughout.',
      literary:
        'Grammatically it hangs on the preceding call to humble yourselves: casting anxiety is how that humbling is done. Detaching the verse removes the connection between pride and the refusal to hand anything over.',
      immediate:
        'Verse 8 follows with a call to sobriety and watchfulness, so this is not an invitation to passivity. Verse 9 adds that the same sufferings are being endured by others, which is a refusal of isolation.',
      originalLanguage: [
        {
          term: 'epiripsantes',
          language: 'Greek',
          gloss: 'having thrown upon',
          significance:
            'The verb used of throwing garments onto the colt in the triumphal entry. It is a decisive act of transfer rather than a gradual easing.',
        },
        {
          term: 'melei auto peri hymon',
          language: 'Greek',
          gloss: 'it matters to him concerning you',
          significance:
            'The ground of the command is God s own concern, not the member s technique. This is what distinguishes the verse from an instruction to try harder at letting go.',
        },
      ],
    },
    application: {
      principle:
        'Anxiety is handed over on the ground that God is concerned, and the handing over is an act of humility rather than of technique.',
      relevance:
        'Useful for a spouse carrying a marriage alone who has made self-reliance into a virtue. The humility connection usually does the real work.',
      interventions: [
        'Restore the link to humbling, which reframes compulsive self-reliance as something other than strength.',
        'Name what is actually being carried; casting is hard to do with an undefined mass.',
        'Pair with verse 9 where a member believes they are uniquely afflicted.',
      ],
      clinicalParallels: [
        'Cognitive and emotional offloading',
        'Help-seeking as a protective factor',
        'Hyper-responsibility as a maintaining belief',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be used to discourage practical action, medical care or safety planning in favour of leaving it with God.',
        'A member in danger is being told to cast their fear on God rather than to act on it.',
      ],
      insteadSay:
        'Casting your cares on God has never meant doing nothing. The same letter calls for alertness in the next breath. Pray, and take the practical step too.',
      requiresSafetyResources: true,
    },
    crossReferences: ['php-4-6', 'psa-34-18', 'php-2-3'],
    disagreements: ['scripture-and-clinical-care'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'gal-5-22',
    ref: { book: 'Galatians', chapter: 5, verse: 22, endVerse: 23 },
    citation: 'Galatians 5:22',
    primaryTopic: 'spiritual_growth',
    topics: ['spiritual_growth', 'conflict', 'love', 'marriage'],
    keywords: ['fruit of the spirit', 'patience', 'self-control', 'gentleness', 'character'],
    context: {
      historical:
        'Written to congregations being pressed to adopt the law as the route to belonging. Paul s whole argument is that transformation comes by the Spirit rather than by rule-keeping, which governs how the list is to be read.',
      literary:
        'Fruit is singular against a plural list of works of the flesh. The grammar suggests one character with nine aspects rather than nine separate achievements, and it is agricultural: fruit is grown, not manufactured.',
      immediate:
        'The list of the works of the flesh immediately before includes enmity, strife, jealousy and outbursts of anger, which are precisely the marital failures couples present with.',
      originalLanguage: [
        {
          term: 'karpos',
          language: 'Greek',
          gloss: 'fruit, singular',
          significance:
            'Against the plural works of the flesh. The contrast is between something produced by effort and something grown by cultivation, which changes what a counsellor asks a member to do.',
        },
        {
          term: 'enkrateia',
          language: 'Greek',
          gloss: 'self-mastery, control from within',
          significance:
            'Placed last and governing the rest in practice. It is control exercised from inside rather than imposed, which is why it survives when nobody is watching.',
        },
      ],
    },
    application: {
      principle:
        'Christian character is grown rather than manufactured, and the qualities listed are the ones marriage most exposes.',
      relevance:
        'The best framework in the corpus for a spouse committed to changing. It replaces resolution with cultivation and so survives the first failure.',
      interventions: [
        'Choose one aspect to cultivate rather than all nine; the singular fruit permits this.',
        'Where a spouse has repeatedly resolved and failed, the grown rather than manufactured distinction is usually the turning point.',
        'Use it on oneself only. The list becomes an audit of the other spouse with remarkable speed.',
      ],
      clinicalParallels: [
        'Values-based behaviour change over outcome-based resolutions',
        'Habit formation and incremental practice',
        'Self-regulation as a trainable capacity',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A spouse is being told their lack of patience or gentleness under abuse shows the Spirit is absent in them.',
        'It would be used to require someone to be gentle in response to cruelty.',
      ],
      insteadSay:
        'This list describes what the Spirit grows over time, not a test you pass while being mistreated. Reacting badly to being hurt is not evidence against your faith.',
      requiresSafetyResources: false,
    },
    crossReferences: ['php-2-3', 'rom-12-2', '1co-13-4', 'pro-29-11'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'php-2-3',
    ref: { book: 'Philippians', chapter: 2, verse: 3, endVerse: 4 },
    citation: 'Philippians 2:3',
    primaryTopic: 'spiritual_growth',
    topics: ['spiritual_growth', 'conflict', 'marriage', 'love'],
    keywords: ['humility', 'selfish ambition', 'others interests', 'pride', 'winning'],
    context: {
      historical:
        'Addressed to a congregation with a named disagreement between two women later in the letter. The appeal for unity is concrete rather than abstract.',
      literary:
        'It introduces the hymn about Christ emptying himself, which supplies the pattern. Paul does not argue for humility as a virtue in itself; he grounds it in an example.',
      immediate:
        'Verse 4 adds that each should look also to the interests of others, which preserves one s own interests rather than erasing them. The also is frequently dropped and the loss matters.',
      originalLanguage: [
        {
          term: 'eritheia',
          language: 'Greek',
          gloss: 'selfish ambition, partisan rivalry, canvassing for office',
          significance:
            'Originally political manoeuvring for position. It describes exactly the dynamic of a couple campaigning to be the one who is right.',
        },
        {
          term: 'kenodoxia',
          language: 'Greek',
          gloss: 'empty glory, vanity',
          significance:
            'Glory with nothing inside it. Winning an argument with one s spouse is a precise instance.',
        },
      ],
    },
    application: {
      principle:
        'Regarding the other as more important dismantles the contest, and one s own interests are included rather than erased.',
      relevance:
        'Addresses the competitive structure underneath most recurring marital arguments, where the subject changes and the contest does not.',
      interventions: [
        'Name the contest. Ask what each spouse would have to give up to stop competing.',
        'Keep the also in verse 4 in view with a spouse who has disappeared into the marriage; this passage does not ask for self-erasure.',
        'Use the Christ hymn as the model, since it shows self-giving freely chosen rather than extracted.',
      ],
      clinicalParallels: [
        'Accepting influence from a partner as a predictor of stability',
        'Zero-sum thinking in conflict',
        'Distinguishing healthy accommodation from self-silencing',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A spouse who already defers in everything is being told to consider themselves less.',
        'It would be used to require someone to prioritise an abusive partner s interests over their own safety.',
        'Self-silencing is already the presenting problem.',
      ],
      insteadSay:
        'Verse 4 says look also to the interests of others; your own interests remain in the sentence. This passage is not a call to disappear, and it never requires putting someone else s wishes above your safety.',
      requiresSafetyResources: true,
    },
    crossReferences: ['gal-5-22', '1co-13-4', 'eph-5-25'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'rom-12-2',
    ref: { book: 'Romans', chapter: 12, verse: 2 },
    citation: 'Romans 12:2',
    primaryTopic: 'spiritual_growth',
    topics: ['spiritual_growth', 'emotional_wellbeing'],
    keywords: ['renewing of the mind', 'transformed', 'conformed', 'discernment', 'thinking'],
    context: {
      historical:
        'Opens the practical section of Romans, after eleven chapters of argument. The therefore matters: conduct follows from what has been established, not from exhortation alone.',
      literary:
        'Two passive imperatives in contrast, do not be conformed and be transformed, with the means given as the renewing of the mind and the purpose as discerning what God wills.',
      immediate:
        'Verse 1 presents the body as a living sacrifice and verse 3 warns against thinking of oneself too highly. The renewed mind is immediately applied to self-estimation, which is a narrower and more useful target than the verse is usually given.',
      originalLanguage: [
        {
          term: 'metamorphousthe',
          language: 'Greek',
          gloss: 'be transformed, changed in form',
          significance:
            'Present passive imperative: a continuing process undergone rather than a single achievement. The same verb describes the transfiguration.',
        },
        {
          term: 'anakainosei tou noos',
          language: 'Greek',
          gloss: 'by the renewing of the mind',
          significance:
            'Nous covers the whole thinking faculty, including the way one evaluates and judges. The mechanism Paul names is a change in how one thinks, not in how one feels.',
        },
      ],
    },
    application: {
      principle:
        'Change proceeds through a renewed way of thinking, continuously and as something undergone rather than achieved.',
      relevance:
        'The best biblical warrant for the cognitive work in integrated counselling. Members suspicious of therapy often accept the approach once they see this verse describes something close to its mechanism.',
      interventions: [
        'Use to bridge to cognitive work, which is often the first point at which a sceptical member engages with it.',
        'Identify the specific pattern to be renewed; the verse names a mechanism and the member supplies the content.',
        'Keep the passive in view: it is undergone, which protects a member from treating slow progress as failure.',
      ],
      clinicalParallels: [
        'Cognitive restructuring and the identification of automatic thoughts',
        'Schema-level work on long-standing beliefs',
        'Metacognitive awareness',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be used to tell someone their accurate perception of being mistreated is a thinking pattern to be renewed. Gaslighting with this verse is a known pastoral failure.',
        'A member with intrusive thoughts from trauma is told to think differently without trauma-informed care.',
      ],
      insteadSay:
        'Renewing the mind is not relabelling something true as distorted. If your perception of how you are being treated is accurate, the thing that needs to change is the treatment. Intrusive memories after trauma are a medical matter and respond to proper treatment.',
      requiresSafetyResources: false,
    },
    crossReferences: ['gal-5-22', 'php-4-6', 'pro-3-5'],
    disagreements: ['scripture-and-clinical-care'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'pro-3-5',
    ref: { book: 'Proverbs', chapter: 3, verse: 5, endVerse: 6 },
    citation: 'Proverbs 3:5',
    primaryTopic: 'spiritual_growth',
    topics: ['spiritual_growth', 'separation', 'emotional_wellbeing'],
    keywords: ['trust', 'lean not on your own understanding', 'guidance', 'decisions', 'direction'],
    context: {
      historical:
        'Parental instruction to a young person about to make consequential decisions, in a tradition that prized acquired understanding highly.',
      literary:
        'A chiasm: trust and do not lean, acknowledge and he will direct. The contrast is between two sources of reliance, not between faith and thinking, which matters because the book elsewhere spends its whole length commending the acquisition of understanding.',
      immediate:
        'Verse 7 immediately warns against being wise in one s own eyes, which clarifies the target: self-sufficiency, not reasoning.',
      originalLanguage: [
        {
          term: 'binah',
          language: 'Hebrew',
          gloss: 'understanding, discernment',
          significance:
            'The very thing Proverbs urges the reader to acquire. The warning is therefore against leaning the full weight on it, not against having it, which rules out the anti-intellectual reading.',
        },
        {
          term: 'yashar',
          language: 'Hebrew',
          gloss: 'to make straight, level, smooth',
          significance:
            'Straight paths, not easy ones. The promise is direction rather than the removal of obstacles.',
        },
      ],
    },
    application: {
      principle:
        'Reliance rests on God rather than on one s own understanding alone, which is a warning against self-sufficiency rather than against thinking.',
      relevance:
        'Appears constantly when a member faces a major decision. Correcting the anti-rational misreading is usually necessary before it can be used.',
      interventions: [
        'Say explicitly that this is not a prohibition on reasoning, counsel or professional advice. Proverbs commends all three repeatedly.',
        'Use with a member paralysed by a decision, to reduce the weight they are placing on getting it right alone.',
        'Note that the promise is straight paths, not comfortable ones, which guards against expecting an easy outcome as confirmation.',
      ],
      clinicalParallels: [
        'Tolerance of uncertainty in decision-making',
        'Reducing the burden of perceived sole responsibility',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be used to discourage seeking legal, medical or professional advice.',
        'A member is being told to trust God rather than act on a safety concern.',
        'Someone is pressing a member to override their own well-founded judgment about a person who has harmed them.',
      ],
      insteadSay:
        'This warns against leaning your whole weight on your own understanding, not against using it. Proverbs itself tells you to seek counsel. Trusting God and getting proper advice belong together, and your judgment about someone who has hurt you is evidence, not a lack of trust.',
      requiresSafetyResources: true,
    },
    crossReferences: ['rom-12-2', 'pro-22-3', 'php-4-6'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
]
