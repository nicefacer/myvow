/**
 * Passage records: communication, conflict, forgiveness.
 *
 * The forgiveness records are the ones most likely to do harm if applied
 * flatly. Scripture holds together a command to forgive and a refusal to
 * call unrepented harm settled; a counselling engine that flattens that into
 * "forgive and move on" is not being more biblical, it is being less.
 *
 * Plain ASCII; Greek and Hebrew transliterated.
 */
import type { PassageRecord } from '@/lib/sie/types'

const AUTHORED = 'MyVow clinical and pastoral review panel'
const TEXT_SOURCE = 'World English Bible (WEB), public domain, via scripture_verses'
const REVIEWED = '2026-11-14'

export const RELATING_RECORDS: PassageRecord[] = [
  {
    id: 'jam-1-19',
    ref: { book: 'James', chapter: 1, verse: 19, endVerse: 20 },
    citation: 'James 1:19',
    primaryTopic: 'communication',
    topics: ['communication', 'conflict', 'spiritual_growth'],
    keywords: ['listen', 'slow to speak', 'slow to anger', 'interrupting', 'hearing'],
    context: {
      historical:
        'A letter of practical wisdom to scattered Jewish Christian congregations, concerned throughout with the gap between professed faith and actual conduct, and preoccupied with speech.',
      literary:
        'Three imperatives in ascending order, placed just before the command to receive the implanted word. The order is the argument: hearing comes first and anger last, and the sequence is usually reversed in practice.',
      immediate:
        'Verse 20 supplies the reason and is the half that is usually dropped. Human anger does not produce the righteousness it believes it is defending, which is a claim about anger s effectiveness rather than about its sinfulness.',
      originalLanguage: [
        {
          term: 'tachys eis to akousai',
          language: 'Greek',
          gloss: 'swift to the hearing',
          significance:
            'Hearing is given the verb of speed, the thing people normally want from a reply. Speed is reassigned from answering to listening.',
        },
      ],
    },
    application: {
      principle:
        'Listening comes before speaking, and anger last of all, because anger does not accomplish what the angry person thinks it will.',
      relevance:
        'The most directly usable communication text in the corpus. It gives a couple a sequence they can practise rather than an abstraction they can agree with and ignore.',
      interventions: [
        'Have each spouse summarise the other to the other s satisfaction before replying; the passage becomes a procedure rather than a sentiment.',
        'Use verse 20 with a spouse who believes their anger is the only thing that gets a response, and test that belief against the last month.',
        'Pair with a concrete pause: the delay is the practice.',
      ],
      clinicalParallels: [
        'Active and reflective listening protocols in couples work',
        'Time-out and physiological self-soothing to interrupt escalation',
        'Speaker-listener technique in behavioural marital therapy',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A spouse is being told to listen quietly while being verbally abused or demeaned.',
        'Slow to anger is used to pathologise a legitimate protest about being harmed.',
      ],
      insteadSay:
        'Listening well does not mean absorbing contempt without objection. Anger at being mistreated is not the problem this passage is addressing.',
      requiresSafetyResources: false,
    },
    crossReferences: ['pro-15-1', 'pro-18-13', 'eph-4-26'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'pro-15-1',
    ref: { book: 'Proverbs', chapter: 15, verse: 1 },
    citation: 'Proverbs 15:1',
    primaryTopic: 'communication',
    topics: ['communication', 'conflict'],
    keywords: ['gentle answer', 'harsh word', 'wrath', 'de-escalation', 'tone'],
    context: {
      historical:
        'Wisdom sayings collected for the instruction of the young, observational rather than legal: they describe how things generally go, not what is guaranteed.',
      literary:
        'Antithetic parallelism, the standard proverbial form, in which the second line states the inverse of the first. The subject of both halves is the effect of tone on an interaction already under way.',
      immediate:
        'It opens a run of proverbs about the tongue, which gives the collection a sustained interest in speech as the hinge of conflict.',
      originalLanguage: [
        {
          term: 'ma-aneh rak',
          language: 'Hebrew',
          gloss: 'a soft or tender answer',
          significance:
            'Rak describes softness of texture. The proverb is about manner rather than content: the same point delivered softly and harshly produces different outcomes.',
        },
      ],
    },
    application: {
      principle:
        'Tone determines escalation independently of whether the content is correct.',
      relevance:
        'Nearly every couple in conflict reports being right. This passage shifts attention to delivery without requiring either to concede the substance.',
      interventions: [
        'Ask a spouse to repeat the same sentence twice, harshly and gently, and name the difference in the other s response.',
        'Treat it as a general tendency, not a promise: a gentle answer does not always calm an angry person, and a member whose gentleness has not worked should not conclude they failed.',
      ],
      clinicalParallels: [
        'Gottman s harsh start-up and its predictive relationship to conversation outcome',
        'De-escalation through tone, pacing and volume',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A spouse has been gentle for years and is being told their tone caused the other s rage.',
        'It would imply that someone could have prevented being harmed by speaking more softly.',
      ],
      insteadSay:
        'Proverbs describe what usually helps, not what always works. If gentleness has not stopped how you are being treated, that is about the other person s choices, not your tone.',
      requiresSafetyResources: true,
    },
    crossReferences: ['jam-1-19', 'eph-4-29', 'pro-29-11'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'eph-4-29',
    ref: { book: 'Ephesians', chapter: 4, verse: 29 },
    citation: 'Ephesians 4:29',
    primaryTopic: 'communication',
    topics: ['communication', 'conflict', 'love'],
    keywords: ['corrupt speech', 'building up', 'grace', 'contempt', 'words'],
    context: {
      historical:
        'Instructions to a mixed congregation learning to live as one community, set against the ordinary speech habits of the surrounding culture.',
      literary:
        'The same put-off and put-on structure as the surrounding verses: not merely stop saying the destructive thing, but replace it with speech that supplies something the hearer needs.',
      immediate:
        'It stands three verses after the anger instruction and two before the command to put away bitterness and malice, so Paul treats anger and speech as one problem.',
      originalLanguage: [
        {
          term: 'sapros',
          language: 'Greek',
          gloss: 'rotten, putrid, as of spoiled fruit or fish',
          significance:
            'A word about decay rather than vulgarity. The concern is speech that corrupts the hearer, which is why contempt qualifies and mere crudeness may not.',
        },
        {
          term: 'pros oikodomen tes chreias',
          language: 'Greek',
          gloss: 'for the building up of the need',
          significance:
            'Edification is measured against what this hearer actually needs now, not against what the speaker wishes to discharge.',
        },
      ],
    },
    application: {
      principle:
        'Speech is to be measured by what it builds in the hearer, not by whether it was deserved or accurate.',
      relevance:
        'The standard it sets is unusually practical: before speaking, ask what this will build. It is a usable filter for couples whose arguments are accurate and corrosive.',
      interventions: [
        'Introduce the filter as a question asked before speaking rather than a rule enforced afterwards.',
        'Use it to name contempt specifically, which is the form of corrupt speech most predictive of marital breakdown.',
        'Note that it does not forbid hard truths; it governs how they are delivered and to what end.',
      ],
      clinicalParallels: [
        'Contempt as the strongest single predictor of divorce in Gottman s longitudinal work',
        'Communication skills training in behavioural couples therapy',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be used to silence disclosure of abuse on the grounds that it is not edifying.',
        'A spouse is told that naming a real betrayal is corrupt speech.',
      ],
      insteadSay:
        'Telling the truth about being harmed is not corrupt speech. This verse governs contempt and cruelty, not honesty about what has happened to you.',
      requiresSafetyResources: false,
    },
    crossReferences: ['eph-4-26', 'pro-15-1', '1co-13-4'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'pro-18-13',
    ref: { book: 'Proverbs', chapter: 18, verse: 13 },
    citation: 'Proverbs 18:13',
    primaryTopic: 'communication',
    topics: ['communication', 'conflict'],
    keywords: ['answering before hearing', 'assumptions', 'interrupting', 'folly'],
    context: {
      historical:
        'Wisdom instruction originally shaped for those who would judge disputes and give counsel, where answering before hearing had immediate practical consequences.',
      literary:
        'A one-line verdict rather than a comparison. It names the behaviour and passes judgment on it in the same breath, with no mitigating clause.',
      immediate:
        'The surrounding verses concern the weight of words and the first speaker in a legal case seeming right until the other is examined, which is the same concern applied to procedure.',
    },
    application: {
      principle:
        'Replying before you have understood is not merely unhelpful; the text calls it foolish and shameful.',
      relevance:
        'Precisely targeted at the mind-reading and pre-loaded rebuttal that characterise long-married couples in conflict.',
      interventions: [
        'Ask each spouse to state the other s position so well that the other agrees, before answering it.',
        'Where one habitually finishes the other s sentences, use the verse to name the pattern without name-calling.',
      ],
      clinicalParallels: [
        'Mind-reading as a cognitive distortion in couples work',
        'Structured turn-taking to interrupt premature rebuttal',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be used to dismiss a spouse s accurate pattern recognition as a failure to listen. Someone who has heard the same promise many times is not answering before hearing.',
      ],
      insteadSay:
        'Recognising a pattern you have lived through many times is not the same as refusing to listen. Both things can be true, and your experience counts as evidence.',
      requiresSafetyResources: false,
    },
    crossReferences: ['jam-1-19', 'pro-15-1'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'eph-4-26',
    ref: { book: 'Ephesians', chapter: 4, verse: 26, endVerse: 27 },
    citation: 'Ephesians 4:26',
    primaryTopic: 'conflict',
    topics: ['conflict', 'communication', 'emotional_wellbeing', 'spiritual_growth'],
    keywords: ['anger', 'sin', 'sundown', 'wrath', 'self-control', 'resentment'],
    context: {
      historical:
        'Written to a congregation being taught to live differently from the surrounding culture, in a section contrasting the old self with the new. Paul quotes the Greek version of Psalm 4:4.',
      literary:
        'Two imperatives in tension, then a consequence. Paul does not forbid anger; he brackets it with a time limit and a warning. The structure assumes anger will occur in a healthy community and asks what is done with it.',
      immediate:
        'It follows the command to speak truth with one s neighbour because we are members of one another, and precedes the instruction to the thief to work and give. The context is conduct inside a community of people who must keep living with each other.',
      originalLanguage: [
        {
          term: 'orgizesthe kai me hamartanete',
          language: 'Greek',
          gloss: 'be angry and do not sin',
          significance:
            'Two imperatives joined. Whether the first is permission or concession is debated, but either way the sentence treats the experience of anger and sinful conduct in anger as separable, which is the pastoral point.',
        },
        {
          term: 'parorgismos',
          language: 'Greek',
          gloss: 'exasperation, provocation, a state of irritation',
          significance:
            'Distinct from orge in the first clause. The word in the sundown phrase denotes the settled irritated state, so the time limit falls on the grudge rather than on the initial flare.',
        },
      ],
    },
    application: {
      principle:
        'Anger is not an excuse for sinful conduct, and the time it is nursed is the thing to watch.',
      relevance:
        'Helps couples distinguish feeling angry from behaving destructively while angry. It is one of the few texts that lets a counsellor validate the emotion and address the behaviour in the same breath.',
      interventions: [
        'Separate the three questions: what happened, what you felt, what you did. Most couples fuse them.',
        'Treat the sundown clause as a practice: agree a time by which the matter is either addressed or explicitly deferred, rather than left open.',
        'Where one spouse believes anger itself is sinful, the first clause usually does more work than anything else in the corpus.',
      ],
      clinicalParallels: [
        'Emotional regulation and the distinction between affect and behaviour',
        'Structured repair and conflict resolution with an agreed time boundary',
        'Rumination as the maintaining mechanism in anger',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A spouse is in an unsafe situation. The sundown clause must never be read as requiring same-day reconciliation with someone who is dangerous.',
        'It would be used to hurry a betrayed partner past a legitimate process of grief and rebuilt trust.',
        'An abusive partner cites it to demand the matter be dropped by bedtime.',
      ],
      insteadSay:
        'This passage addresses nursing a grudge, not the time it takes to recover from being harmed. It has never required anyone to reconcile before they are safe, and resolving a conflict is not the same as pretending it did not happen.',
      requiresSafetyResources: true,
    },
    crossReferences: ['jam-1-19', 'pro-15-1', 'pro-29-11', 'eph-4-29'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: ['Alford, The Greek Testament (public domain)'],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'pro-29-11',
    ref: { book: 'Proverbs', chapter: 29, verse: 11 },
    citation: 'Proverbs 29:11',
    primaryTopic: 'conflict',
    topics: ['conflict', 'emotional_wellbeing', 'spiritual_growth'],
    keywords: ['venting', 'self-control', 'temper', 'restraint', 'fool'],
    context: {
      historical:
        'From the Hezekiah collection, concerned with rulers, judgment and the conduct of those with power over others.',
      literary:
        'A contrast between the fool who discharges everything and the wise who holds it back. The Hebrew idiom is about letting out the whole of one s spirit at once.',
      immediate:
        'Surrounding proverbs concern hasty speech and anger stirring strife, which keeps the subject on the social cost of unrestrained reaction.',
      originalLanguage: [
        {
          term: 'yotsi kol rucho',
          language: 'Hebrew',
          gloss: 'brings out all of his spirit',
          significance:
            'Totality is the issue. The proverb does not commend suppression; it contrasts discharging everything at once with holding it back until it can be dealt with.',
        },
      ],
    },
    application: {
      principle:
        'Wisdom holds anger back for the right moment rather than discharging it whole in the wrong one.',
      relevance:
        'Directly contradicts the folk belief that venting is healthy, which many couples hold and which research does not support.',
      interventions: [
        'Correct the catharsis assumption explicitly; most members have absorbed it and believe it is both healthy and honest.',
        'Distinguish restraint from suppression: the proverb commends timing, not silence, and a spouse who never says anything is not practising this verse.',
      ],
      clinicalParallels: [
        'Evidence that venting tends to maintain rather than discharge anger',
        'Distress tolerance and delay skills',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A spouse who already suppresses everything is being told to hold back more.',
        'It would be used to characterise someone s disclosure of harm as venting.',
      ],
      insteadSay:
        'This proverb is about timing, not silence. If you have been holding everything in, the wise thing may be to say it, with support, to someone safe.',
      requiresSafetyResources: false,
    },
    crossReferences: ['eph-4-26', 'jam-1-19', 'gal-5-22'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'mat-18-15',
    ref: { book: 'Matthew', chapter: 18, verse: 15, endVerse: 17 },
    citation: 'Matthew 18:15',
    primaryTopic: 'conflict',
    topics: ['conflict', 'communication', 'forgiveness'],
    keywords: ['confrontation', 'privately', 'witnesses', 'church discipline', 'accountability'],
    context: {
      historical:
        'Part of Jesus teaching on life within the community of disciples, framed between the parable of the lost sheep and the question about forgiveness. The procedure assumes a community small enough for everyone to be known.',
      literary:
        'An escalating sequence with a stated purpose at each stage: to gain back the brother. Restoration, not adjudication, is the goal the text names, which constrains how the later stages may be used.',
      immediate:
        'It is immediately followed by Peter s question about how often to forgive, so the passage was never meant to stand alone as a disciplinary mechanism.',
    },
    application: {
      principle:
        'Address a wrong with the person first and privately, escalating only as necessary, with restoration as the aim throughout.',
      relevance:
        'Useful where a couple s conflicts are routinely conducted through third parties, in-laws, church leaders or social media before the two have spoken.',
      interventions: [
        'Name the triangulation pattern and return the first conversation to the two of them.',
        'Where escalation is genuinely needed, help choose the one or two people carefully; the text envisages witnesses, not an audience.',
      ],
      clinicalParallels: [
        'Triangulation in family systems theory',
        'Direct communication norms in couples work',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'The wrong is abuse. Private confrontation with an abuser is dangerous, and this passage must never be used to discourage reporting, involving authorities, or seeking immediate safety.',
        'A congregation is using the procedure to discipline a victim for disclosing.',
        'There is coercive control, which makes a private conversation between unequal parties unsafe by definition.',
      ],
      insteadSay:
        'This procedure assumes two people on equal footing and a wrong that can safely be raised face to face. Where someone has been abused, going privately to the abuser is dangerous. Safety and proper reporting come first, and nothing in scripture requires you to confront someone who may hurt you.',
      requiresSafetyResources: true,
    },
    crossReferences: ['luk-17-3', 'mat-18-21', 'rom-12-18'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'rom-12-18',
    ref: { book: 'Romans', chapter: 12, verse: 18 },
    citation: 'Romans 12:18',
    primaryTopic: 'conflict',
    topics: ['conflict', 'forgiveness', 'separation'],
    keywords: ['peace', 'as far as it depends on you', 'limits', 'responsibility'],
    context: {
      historical:
        'Written to Christians in Rome facing hostility they could not control, in a section on living among people who may be enemies.',
      literary:
        'Two qualifications precede the command, and both are deliberate: if it is possible, and as much as it depends on you. Paul builds the limits into the instruction rather than adding them as an afterthought.',
      immediate:
        'It stands between blessing persecutors and refusing revenge, so the peace in view is pursued under conditions of genuine hostility.',
      originalLanguage: [
        {
          term: 'to ex hymon',
          language: 'Greek',
          gloss: 'the part that is from you',
          significance:
            'Marks a boundary of responsibility. Paul assumes peace may prove impossible and declines to hold the reader responsible for the other party s refusal.',
        },
      ],
    },
    application: {
      principle:
        'You are responsible for your own part in seeking peace and not for the outcome, which may not be available.',
      relevance:
        'One of the most freeing texts for a spouse exhausting themselves to restore a marriage the other has left. Scripture itself concedes that peace may not be possible.',
      interventions: [
        'Separate what is theirs to do from what is not, concretely, in writing if helpful.',
        'Use with a member in prolonged one-sided reconciliation efforts, where the qualifications usually land harder than any encouragement.',
      ],
      clinicalParallels: [
        'Locus of control and responsibility mapping',
        'Acceptance of unchangeable circumstances alongside committed action on what remains',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be read as requiring peace at any cost, including continued exposure to harm.',
      ],
      insteadSay:
        'The verse has two limits built into it: if possible, and as far as it depends on you. Sometimes peace is not possible, and scripture says so plainly rather than blaming you for it.',
      requiresSafetyResources: false,
    },
    crossReferences: ['mat-18-15', 'col-3-13', '1co-7-10'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'col-3-13',
    ref: { book: 'Colossians', chapter: 3, verse: 13 },
    citation: 'Colossians 3:13',
    primaryTopic: 'forgiveness',
    topics: ['forgiveness', 'conflict', 'love'],
    keywords: ['bearing with', 'forgiving', 'complaint', 'grievance', 'as Christ forgave'],
    context: {
      historical:
        'Instructions to a young congregation on how to live together, written while Paul was imprisoned and concerned with a community under pressure from competing teaching.',
      literary:
        'Part of the put-on list following the put-off list. Bearing with and forgiving are paired: the first covers ongoing friction, the second specific wrongs, and keeping them distinct prevents treating every irritation as a transgression.',
      immediate:
        'It is surrounded by compassion, kindness, humility, gentleness and patience, and followed by love as the binding garment. Forgiveness appears as one practice among several rather than as the single demand.',
      originalLanguage: [
        {
          term: 'charizomenoi',
          language: 'Greek',
          gloss: 'granting as a gift, dealing graciously with',
          significance:
            'Built on the word for grace rather than on the vocabulary of release from debt. Forgiveness here is something given, which is why it cannot be extracted from someone on demand.',
        },
        {
          term: 'momphe',
          language: 'Greek',
          gloss: 'a complaint, a cause for blame',
          significance:
            'A real grievance, not an imagined one. The text assumes the complaint is legitimate, which is what makes the instruction costly rather than dismissive.',
        },
      ],
    },
    application: {
      principle:
        'Forgiveness is given as a gift, in the manner Christ gave it, and the grievance it addresses is assumed to be genuine.',
      relevance:
        'The central forgiveness text in marital work, and the one most often used to pressure people. The counselling task is usually to slow it down rather than to apply it.',
      interventions: [
        'Distinguish forgiveness from reconciliation, from trust and from the removal of consequences. They are four different things and conflating them is the commonest harm done with this verse.',
        'Where a betrayed spouse is being pressed to forgive quickly, name the pressure as pressure. A gift that is demanded is not a gift.',
        'Let it be a process with a direction rather than an event with a deadline.',
      ],
      clinicalParallels: [
        'Forgiveness interventions that distinguish decisional from emotional forgiveness',
        'Trust rebuilding as a behavioural process independent of forgiveness',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'Forgiveness is being presented as an obligation to tolerate violence, abandon boundaries, or reconcile without safety and accountability.',
        'A spouse is being told that forgiving means returning to an unsafe home or dropping legal protection.',
        'The harm is ongoing and unrepented, and forgiveness is being used to close the subject.',
      ],
      insteadSay:
        'Forgiving someone is not the same as trusting them, returning to them, or treating what happened as settled. Biblical forgiveness has never obliged anyone to stay where they are being harmed, and safety and accountability come first.',
      requiresSafetyResources: true,
    },
    crossReferences: ['mat-18-21', 'luk-17-3', '2co-7-10', '1co-13-4'],
    disagreements: ['forgiveness-and-reconciliation'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'mat-18-21',
    ref: { book: 'Matthew', chapter: 18, verse: 21, endVerse: 22 },
    citation: 'Matthew 18:21',
    primaryTopic: 'forgiveness',
    topics: ['forgiveness', 'conflict'],
    keywords: ['seventy times seven', 'how often', 'repeated', 'limit', 'mercy'],
    context: {
      historical:
        'Peter s question reflects rabbinic discussion of how many times forgiveness was required, with three times a commonly cited limit. His offer of seven was generous by that standard.',
      literary:
        'Jesus answer refuses the counting frame rather than raising the number; the figure is deliberately beyond practical tallying. The parable of the unforgiving servant follows immediately and interprets it.',
      immediate:
        'It comes directly after the procedure for confronting a wrong, which means the two passages are meant to be read together: the same teaching that tells you to confront tells you not to keep score.',
    },
    application: {
      principle:
        'Forgiveness is not to be rationed by a count, because keeping the count is itself the problem being addressed.',
      relevance:
        'Frequently arrives already misused, as an argument that a spouse must absorb a repeated harm indefinitely. The counselling task is to restore what the passage does and does not say.',
      interventions: [
        'Read alongside Luke 17:3, where repentance is named. Neither passage cancels the other and holding both is the honest position.',
        'Where a member is being told to forgive the same unrepented harm repeatedly, distinguish forgiving from permitting, and keep the safety question separate from the forgiveness question.',
      ],
      clinicalParallels: [
        'Rumination and grievance rehearsal as maintaining factors',
        'Distinguishing acceptance of the past from permission for the future',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It is cited to require a spouse to stay in a cycle of repeated abuse, infidelity or coercion.',
        'An unrepentant partner uses it to reset accountability after each incident.',
      ],
      insteadSay:
        'This passage refuses to let forgiveness be rationed. It does not oblige you to stay in a repeating cycle of harm, and a pattern of repeated harm is information about safety, which is a separate question from forgiveness.',
      requiresSafetyResources: true,
    },
    crossReferences: ['col-3-13', 'luk-17-3', 'mat-18-15'],
    disagreements: ['forgiveness-and-reconciliation'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'luk-17-3',
    ref: { book: 'Luke', chapter: 17, verse: 3, endVerse: 4 },
    citation: 'Luke 17:3',
    primaryTopic: 'forgiveness',
    topics: ['forgiveness', 'conflict', 'infidelity'],
    keywords: ['rebuke', 'repent', 'accountability', 'conditions', 'confrontation'],
    context: {
      historical:
        'Teaching to the disciples on life together, immediately after a severe warning about causing others to stumble.',
      literary:
        'A three-part sequence that is usually quoted in part: be careful, rebuke, and if there is repentance, forgive. Luke preserves the rebuke that Matthew s parallel does not emphasise, which is why the two passages are often set against each other.',
      immediate:
        'The disciples respond by asking for more faith, which suggests they found the instruction hard rather than permissive.',
      originalLanguage: [
        {
          term: 'epitimeson',
          language: 'Greek',
          gloss: 'rebuke, censure, speak sharply to',
          significance:
            'A strong verb. Jesus requires the wrong to be named, not passed over, before forgiveness is discussed.',
        },
        {
          term: 'metanoeo',
          language: 'Greek',
          gloss: 'to change one s mind, turn around',
          significance:
            'Repentance here is a turning, not an apology. The distinction matters in infidelity work, where words are often offered in place of change.',
        },
      ],
    },
    application: {
      principle:
        'Scripture requires a wrong to be named, and connects forgiveness with genuine turning rather than with words alone.',
      relevance:
        'The necessary counterweight to the forgiveness texts. Without it, biblical counselling collapses into pressure on the person who was hurt.',
      interventions: [
        'Use to legitimise naming a wrong plainly, which many members believe is unchristian.',
        'Distinguish apology from repentance by behaviour over time; in infidelity work this distinction usually does more than anything else.',
        'Hold alongside Matthew 18:21 rather than choosing between them, and say openly that the texts are in tension.',
      ],
      clinicalParallels: [
        'Accountability and behavioural change as prerequisites for trust repair',
        'Distinguishing remorse from changed behaviour in relational repair',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'Rebuking an abusive partner would put the member at risk. Safety displaces confrontation.',
        'It would be used to withhold inner release from someone who has done the work, or to keep a member tied to monitoring an unrepentant spouse indefinitely.',
      ],
      insteadSay:
        'Naming a wrong is biblical, but not at the cost of your safety. If saying this to them would put you in danger, that is a reason to talk to someone who can help you plan, not a failure to obey.',
      requiresSafetyResources: true,
    },
    crossReferences: ['mat-18-21', 'col-3-13', '2co-7-10', 'mat-18-15'],
    disagreements: ['forgiveness-and-reconciliation'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: '2co-7-10',
    ref: { book: '2 Corinthians', chapter: 7, verse: 10 },
    citation: '2 Corinthians 7:10',
    primaryTopic: 'forgiveness',
    topics: ['forgiveness', 'infidelity', 'spiritual_growth', 'emotional_wellbeing'],
    keywords: ['godly sorrow', 'repentance', 'worldly sorrow', 'remorse', 'shame'],
    context: {
      historical:
        'Paul reflects on a painful letter he sent the Corinthians and on their response to it, relieved that the grief it caused produced change rather than only distress.',
      literary:
        'A contrast between two sorrows distinguished by outcome rather than intensity. The test Paul applies is what the sorrow produced, which makes the verse unusually practical.',
      immediate:
        'Verse 11 lists the evidence of the genuine kind: earnestness, eagerness to clear themselves, indignation, longing, zeal. Paul supplies observable marks rather than asking anyone to judge a heart.',
      originalLanguage: [
        {
          term: 'kata theon lype',
          language: 'Greek',
          gloss: 'sorrow according to God',
          significance:
            'Not a measure of how bad someone feels. The phrase describes sorrow oriented toward God and the person wronged, as opposed to sorrow centred on the consequences to oneself.',
        },
      ],
    },
    application: {
      principle:
        'Sorrow that turns a person around differs from sorrow that only crushes them, and the difference shows in what follows.',
      relevance:
        'The most useful text for the question a betrayed spouse actually asks: is this real? It replaces mind-reading with observable evidence over time.',
      interventions: [
        'Work from verse 11 s marks rather than from the intensity of the apology; distress at being caught is not repentance.',
        'With an unfaithful spouse drowning in shame, distinguish the sorrow that leads somewhere from the sorrow that only incapacitates, since the second often stalls the repair.',
        'Set a timeframe. Sorrow is judged by what it produces, and production takes months rather than days.',
      ],
      clinicalParallels: [
        'Shame versus guilt and their differing effects on behaviour change',
        'Behavioural evidence of change in trust repair after betrayal',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A betrayed spouse would be made responsible for assessing the authenticity of their partner s heart.',
        'It would be used to dismiss genuine depression in a remorseful spouse as merely worldly sorrow; where someone is hopeless or at risk, clinical care comes first.',
      ],
      insteadSay:
        'You do not have to read anyone s heart. Watch what happens over months, and let that answer the question. If the sorrow has become hopelessness or thoughts of self-harm, that needs real clinical help now.',
      requiresSafetyResources: true,
    },
    crossReferences: ['luk-17-3', 'col-3-13', 'psa-51-10'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
]
