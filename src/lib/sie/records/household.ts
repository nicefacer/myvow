/**
 * Passage records: parenting, family, financial relationships.
 *
 * Plain ASCII; Greek and Hebrew transliterated.
 */
import type { PassageRecord } from '@/lib/sie/types'

const AUTHORED = 'MyVow clinical and pastoral review panel'
const TEXT_SOURCE = 'World English Bible (WEB), public domain, via scripture_verses'
const REVIEWED = '2026-11-14'

export const HOUSEHOLD_RECORDS: PassageRecord[] = [
  {
    id: 'eph-6-4',
    ref: { book: 'Ephesians', chapter: 6, verse: 4 },
    citation: 'Ephesians 6:4',
    primaryTopic: 'parenting',
    topics: ['parenting', 'family', 'conflict'],
    keywords: ['provoke', 'children', 'discipline', 'nurture', 'fathers', 'anger'],
    context: {
      historical:
        'Addressed to fathers in a culture where a Roman father s authority over his household was close to absolute. Telling such a man that he could wrong his child by provoking him was a real constraint, not a platitude.',
      literary:
        'The same two-sided structure as the rest of the household code: a prohibition and a positive charge. The prohibition comes first, which puts the father s own conduct ahead of the child s formation.',
      immediate:
        'It answers the preceding instruction to children. Paul consistently gives the party with more power the longer and costlier instruction.',
      originalLanguage: [
        {
          term: 'me parorgizete',
          language: 'Greek',
          gloss: 'do not provoke to anger, do not exasperate',
          significance:
            'The same root as the exasperation in Ephesians 4:26. Paul has already told this congregation what settled irritation does, and now forbids fathers from cultivating it in their children.',
        },
        {
          term: 'paideia',
          language: 'Greek',
          gloss: 'training, formation, upbringing of a whole person',
          significance:
            'Far wider than punishment. The word covers the entire process of forming someone, which is why reading this verse as being about discipline alone narrows it considerably.',
        },
      ],
    },
    application: {
      principle:
        'A parent can genuinely wrong a child by exasperating them, and formation is wider than correction.',
      relevance:
        'Directly applicable where marital conflict is being conducted in front of children, or where one parent s discipline is really displaced anger at the other.',
      interventions: [
        'Ask what the children have witnessed in the last fortnight, specifically.',
        'Where discipline has become a proxy battlefield between the parents, name it as such.',
        'Use the breadth of paideia with parents who equate parenting with correction.',
      ],
      clinicalParallels: [
        'Children exposed to interparental conflict and its developmental effects',
        'Authoritative rather than authoritarian parenting and child outcomes',
        'Co-parenting consistency',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'The discipline of the Lord is being used to justify physical punishment that frightens or injures a child. Where a child may be at risk, safeguarding takes precedence over every other consideration.',
        'A parent protecting a child from the other parent is being told they are undermining authority.',
      ],
      insteadSay:
        'Nothing in this verse permits frightening or hurting a child, and it begins by restraining the parent rather than the child. If a child may be at risk, that has to be acted on now, with the proper authorities.',
      requiresSafetyResources: true,
    },
    crossReferences: ['col-3-21', 'pro-22-6', 'eph-4-26'],
    disagreements: ['corporal-discipline'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'col-3-21',
    ref: { book: 'Colossians', chapter: 3, verse: 21 },
    citation: 'Colossians 3:21',
    primaryTopic: 'parenting',
    topics: ['parenting', 'emotional_wellbeing', 'family'],
    keywords: ['provoke', 'discouraged', 'children', 'despondent', 'withdrawal'],
    context: {
      historical:
        'The parallel household code to Ephesians, shorter and blunter, written to a congregation Paul had not personally founded.',
      literary:
        'Where Ephesians names the positive alternative at length, Colossians names the consequence: the child loses heart. The outcome is psychological and is stated as the reason.',
      immediate:
        'It stands within a list of household relationships introduced by the command to put on love and let the peace of Christ rule, which frames the whole code.',
      originalLanguage: [
        {
          term: 'athymosin',
          language: 'Greek',
          gloss: 'become disheartened, lose spirit, grow despondent',
          significance:
            'Describes a settled loss of motivation rather than a moment of sadness. Paul names the long-term effect on a child of a parent who is persistently hard to please.',
        },
      ],
    },
    application: {
      principle:
        'Persistent parental provocation produces a child who gives up, and scripture names that outcome as the reason to stop.',
      relevance:
        'Useful where a parent is perfectionistic or critical and sees the child s withdrawal as laziness rather than as its result.',
      interventions: [
        'Trace the child s withdrawal back to its antecedents rather than treating it as a character trait.',
        'Where a parent cannot see it, ask what the child would say they can never get right.',
      ],
      clinicalParallels: [
        'Learned helplessness',
        'Criticism and its effect on child self-concept',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A parent already overwhelmed by guilt would be pushed further into paralysis rather than change.',
        'Child depression is being treated as a parenting problem when it needs clinical assessment.',
      ],
      insteadSay:
        'This is about a pattern over time, not about any one bad day, and guilt is not the goal. If a child is persistently low, withdrawn or hopeless, that needs proper assessment rather than only a change at home.',
      requiresSafetyResources: false,
    },
    crossReferences: ['eph-6-4', 'pro-22-6'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'pro-22-6',
    ref: { book: 'Proverbs', chapter: 22, verse: 6 },
    citation: 'Proverbs 22:6',
    primaryTopic: 'parenting',
    topics: ['parenting', 'family', 'spiritual_growth'],
    keywords: ['train up a child', 'the way he should go', 'outcomes', 'adult children'],
    context: {
      historical:
        'Wisdom instruction addressed to those forming the next generation, in a setting where a household s continuity depended on it.',
      literary:
        'A proverb, which is a statement of what generally holds rather than a promise that always does. Reading it as a guarantee turns the book into something it never claimed to be, and that misreading is the source of enormous parental guilt.',
      immediate:
        'The surrounding proverbs concern reputation, generosity and the consequences of folly, with no suggestion anywhere in the collection that outcomes are mechanically produced.',
      originalLanguage: [
        {
          term: 'al pi darko',
          language: 'Hebrew',
          gloss: 'according to his way',
          significance:
            'The Hebrew is ambiguous. It may mean the way he ought to go, or according to his own bent and temperament. The second reading, which is well attested, makes the proverb a call to know a particular child rather than to apply a uniform method.',
        },
      ],
    },
    application: {
      principle:
        'Formation given early tends to persist, and the training commended may be training suited to the particular child.',
      relevance:
        'Almost always arrives attached to guilt, in a parent whose adult child has left the faith or the family. The pastoral work is nearly always to restore the genre.',
      interventions: [
        'Say plainly that proverbs describe tendencies and do not guarantee outcomes, and that scripture itself shows faithful parents with wayward children.',
        'Offer the according to his bent reading where a parent has been applying one method to very different children.',
        'Where a couple blame each other for an adult child s choices, move the conversation to that child s own agency.',
      ],
      clinicalParallels: [
        'Parental self-blame for adult children s outcomes',
        'Temperament and goodness of fit in developmental psychology',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A grieving parent is being told their adult child s choices prove they trained them wrongly.',
        'It is used to assign blame between spouses for a child s difficulties.',
      ],
      insteadSay:
        'This is a proverb about what usually follows, not a promise about every child. Your adult child makes their own choices, and scripture itself records godly parents whose children went their own way.',
      requiresSafetyResources: false,
    },
    crossReferences: ['eph-6-4', 'col-3-21'],
    disagreements: ['proverbs-as-promises'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'mar-10-7',
    ref: { book: 'Mark', chapter: 10, verse: 7, endVerse: 8 },
    citation: 'Mark 10:7',
    primaryTopic: 'family',
    topics: ['family', 'marriage'],
    keywords: ['in-laws', 'leave father and mother', 'one flesh', 'boundaries', 'priority'],
    context: {
      historical:
        'Jesus answers a question about divorce by going behind the Mosaic provision to the creation account. The quotation of Genesis 2:24 is his own appeal to what marriage was for.',
      literary:
        'Mark gives the saying without Matthew s exception clause, which is one reason the two accounts are discussed together. The leaving clause is quoted as given and is not qualified.',
      immediate:
        'The private conversation with the disciples that follows shows they found the teaching demanding, which is a check on reading the passage as a comfortable rule.',
    },
    application: {
      principle:
        'Jesus affirms that marriage forms a union which takes priority over the households each spouse came from.',
      relevance:
        'The usual presenting problem is in-law interference that one spouse will not name because it would mean criticising their own parents.',
      interventions: [
        'Help the spouse whose family of origin is involved to carry the conversation with them; a boundary delivered by the in-married spouse rarely holds.',
        'Separate honouring parents from deferring to them, which is nearly always where the knot is.',
        'Where culture places strong obligations on the parental household, work with that rather than against it, and look for a form the couple can both own.',
      ],
      clinicalParallels: [
        'Generational boundaries in structural family therapy',
        'Culturally responsive work with collectivist family expectations',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'One spouse is using it to isolate the other from supportive family, which is a recognised control tactic.',
        'A member needs their family of origin for safety.',
      ],
      insteadSay:
        'This is about where a couple s primary loyalty sits, not about cutting people off. Being separated from family who care about you is a warning sign in itself, not a mark of a strong marriage.',
      requiresSafetyResources: true,
    },
    crossReferences: ['gen-2-24', '1ti-5-8', 'mat-19-8'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: '1ti-5-8',
    ref: { book: '1 Timothy', chapter: 5, verse: 8 },
    citation: '1 Timothy 5:8',
    primaryTopic: 'family',
    topics: ['family', 'financial', 'marriage'],
    keywords: ['provide', 'household', 'responsibility', 'support', 'neglect'],
    context: {
      historical:
        'The chapter concerns the care of widows and the question of who was responsible for supporting them. The instruction is about adult children and relatives supporting dependent family members, in a society with no state provision.',
      literary:
        'A strongly worded aside inside a procedural passage about enrolling widows. The severity is rhetorical, in service of a specific point about who bears the cost.',
      immediate:
        'Verse 4 has already told children and grandchildren to repay their parents, and verse 16 returns to the subject. The context is caring for dependent relatives, not domestic economics generally.',
      originalLanguage: [
        {
          term: 'pronoei',
          language: 'Greek',
          gloss: 'to think of beforehand, provide for, take thought for',
          significance:
            'Forethought rather than earnings. The word concerns taking responsibility for someone s needs in advance, which widens the verse beyond income.',
        },
      ],
    },
    application: {
      principle:
        'Christians are responsible for the practical needs of dependent family members, and neglecting that is treated with great seriousness.',
      relevance:
        'Arrives most often in disputes about a spouse who is not working, or about how much is owed to ageing parents. Its original subject is dependent relatives, and saying so usually defuses the dispute.',
      interventions: [
        'Restore the context before applying the verse; it is routinely used as a weapon about employment, which is not what it addresses.',
        'Where a spouse cannot work through illness, disability or caring responsibility, say directly that this verse is not about them.',
        'Use for genuine neglect: a spouse withholding money from the household is what the passage actually touches.',
      ],
      clinicalParallels: [
        'Economic abuse as a recognised form of intimate partner violence',
        'Caregiver burden in sandwich-generation households',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A spouse who is unemployed through illness, disability, redundancy or caring work is being shamed with it.',
        'It is used to demand that a member keep supporting someone who is harming them.',
      ],
      insteadSay:
        'This passage is about taking responsibility for dependent relatives, not a verdict on anyone s employment. Being unable to work is not what it addresses, and it does not oblige you to fund someone who is hurting you.',
      requiresSafetyResources: false,
    },
    crossReferences: ['pro-22-7', '1ti-6-9', 'mar-10-7'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'rut-1-16',
    ref: { book: 'Ruth', chapter: 1, verse: 16, endVerse: 17 },
    citation: 'Ruth 1:16',
    primaryTopic: 'family',
    topics: ['family', 'love', 'marriage', 'spiritual_growth'],
    keywords: ['loyalty', 'commitment', 'in-laws', 'chosen family', 'covenant'],
    context: {
      historical:
        'Spoken by a Moabite widow to her Israelite mother-in-law, from a position of no obligation and no advantage. Returning to Bethlehem with Naomi meant becoming a foreigner with no legal protection.',
      literary:
        'Hebrew narrative at its most compressed, rising into near-poetry at the moment of decision and ending in an oath formula. It is the hinge of the book.',
      immediate:
        'Naomi has twice urged both daughters-in-law to go home, and Orpah has done exactly that without reproach from the narrator. Ruth s choice is presented as remarkable precisely because the alternative was reasonable.',
      originalLanguage: [
        {
          term: 'dabaq',
          language: 'Hebrew',
          gloss: 'clung to',
          significance:
            'Verse 14 uses the same verb as Genesis 2:24 for Ruth clinging to Naomi. The covenant vocabulary of marriage is applied here to a relationship between in-laws.',
        },
      ],
    },
    application: {
      principle:
        'Covenant loyalty can be chosen where no obligation requires it, and scripture holds it up as admirable when it is.',
      relevance:
        'Often read at weddings, though it was spoken between in-laws. That is its real value: it is the corpus s best picture of a family relationship built by choice rather than by blood.',
      interventions: [
        'Use where in-law relationships are strained, as a picture of what is possible rather than a standard that condemns.',
        'Note that Orpah is not criticised; the passage commends Ruth without condemning the one who went home, which protects a member who cannot sustain a relationship with difficult in-laws.',
      ],
      clinicalParallels: [
        'Chosen family and its protective function',
        'Commitment as a decision distinct from feeling',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be used to require a member to stay loyal to an abusive or hostile in-law family.',
        'A member is being compared unfavourably with Ruth for having stepped back from a harmful family relationship.',
      ],
      insteadSay:
        'Ruth chose this freely, and the narrator does not criticise Orpah for going home. Loyalty that is demanded rather than given is not what this passage commends.',
      requiresSafetyResources: false,
    },
    crossReferences: ['gen-2-24', 'ecc-4-9', 'col-3-13'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: '1ti-6-9',
    ref: { book: '1 Timothy', chapter: 6, verse: 9, endVerse: 10 },
    citation: '1 Timothy 6:9',
    primaryTopic: 'financial',
    topics: ['financial', 'spiritual_growth', 'marriage'],
    keywords: ['love of money', 'greed', 'debt', 'ruin', 'contentment', 'spending'],
    context: {
      historical:
        'Closing warnings to Timothy about teachers who treated godliness as a route to gain. The target is a particular kind of religious profiteering as much as personal avarice.',
      literary:
        'The verse is precise and the precision is routinely lost: not money, but the love of it; not the root of all evil, but a root of all kinds of evil. Both qualifications matter pastorally.',
      immediate:
        'Verse 8 commends contentment with food and covering, and verses 17 to 19 instruct the rich to be generous rather than to divest. The chapter is not an argument that poverty is holy.',
      originalLanguage: [
        {
          term: 'philargyria',
          language: 'Greek',
          gloss: 'love of silver, avarice',
          significance:
            'A disposition, not a quantity. A person with very little can have it and a person with much may not, which is why the verse cannot be used to read off anyone s spiritual state from their balance.',
        },
      ],
    },
    application: {
      principle:
        'The disposition toward money, not the amount of it, is what scripture identifies as spiritually dangerous.',
      relevance:
        'Financial conflict is among the most common recurring arguments in marriage. This passage moves the conversation from the number to what each spouse is pursuing with it.',
      interventions: [
        'Ask what each spouse believes money secures for them; the underlying fear is usually the real argument.',
        'Where one spouse spends secretly, treat the secrecy as the presenting issue rather than the sum.',
        'Avoid letting the more frugal spouse use the verse as a verdict on the other.',
      ],
      clinicalParallels: [
        'Financial disagreement as a predictor of marital distress',
        'Money scripts and beliefs formed in the family of origin',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member in genuine poverty is being told their anxiety about money is a love of money.',
        'A spouse controlling household finances uses it to deny the other access to money, which is economic abuse.',
      ],
      insteadSay:
        'Worrying about money you do not have is not avarice. If a spouse is controlling your access to money, that is a form of abuse rather than stewardship, and it is worth talking to someone about.',
      requiresSafetyResources: true,
    },
    crossReferences: ['php-4-11', 'pro-22-7', '1ti-5-8'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'pro-22-7',
    ref: { book: 'Proverbs', chapter: 22, verse: 7 },
    citation: 'Proverbs 22:7',
    primaryTopic: 'financial',
    topics: ['financial', 'separation'],
    keywords: ['debt', 'borrower', 'lender', 'servant', 'obligation', 'credit'],
    context: {
      historical:
        'Debt in ancient Israel could end in indentured servitude, so the proverb describes a literal legal consequence rather than offering a metaphor.',
      literary:
        'An observation, not a prohibition. The collection elsewhere regulates lending rather than forbidding borrowing, so the verse reports how debt changes a relationship.',
      immediate:
        'It sits beside the proverb about the prudent seeing danger, and the two are naturally read together on financial risk.',
      originalLanguage: [
        {
          term: 'eved',
          language: 'Hebrew',
          gloss: 'servant, slave, bondman',
          significance:
            'Strong and concrete. The proverb says debt transfers a measure of control over your life to someone else, which is the fact a counsellor needs on the table.',
        },
      ],
    },
    application: {
      principle:
        'Debt transfers control, and scripture states the fact plainly without condemning the borrower.',
      relevance:
        'Useful where one spouse has incurred debt the other did not know about, which is both a financial and a trust problem and needs to be worked as both.',
      interventions: [
        'Treat hidden debt as a disclosure event, with the same care as other disclosures: full picture first, then a plan.',
        'Note that the proverb observes rather than condemns, which makes it easier for a shamed spouse to stay in the conversation.',
        'Refer to proper debt advice; scripture names the dynamic but does not restructure a loan.',
      ],
      clinicalParallels: [
        'Financial infidelity and its effect on trust',
        'Debt stress and its association with depression and anxiety',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member took on debt through coercion or because a partner ran up liabilities in their name, which is economic abuse rather than imprudence.',
        'It would add shame to someone in debt through illness, redundancy or crisis.',
      ],
      insteadSay:
        'Most debt is incurred through circumstance rather than foolishness, and this proverb describes a situation rather than passing a sentence. If debt was taken out in your name without your agreement, that is abuse and there are people who deal with exactly that.',
      requiresSafetyResources: true,
    },
    crossReferences: ['pro-22-3', '1ti-6-9', 'php-4-11'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'php-4-11',
    ref: { book: 'Philippians', chapter: 4, verse: 11, endVerse: 13 },
    citation: 'Philippians 4:11',
    primaryTopic: 'financial',
    topics: ['financial', 'emotional_wellbeing', 'spiritual_growth'],
    keywords: ['contentment', 'learned', 'need', 'plenty', 'strength', 'provision'],
    context: {
      historical:
        'Written from imprisonment to a congregation that had sent Paul financial support. The passage is a thank-you note, which is why he is at pains not to sound as though he were asking for more.',
      literary:
        'Verse 13 is the most frequently detached verse in the New Testament. In place it concludes a sentence about coping with plenty and with want, so the all things are the circumstances just listed, not unlimited capacity.',
      immediate:
        'Verse 14 commends the Philippians for sharing in his trouble, so contentment here does not mean refusing help. Paul is content and grateful for support at the same time.',
      originalLanguage: [
        {
          term: 'emathon',
          language: 'Greek',
          gloss: 'I learned',
          significance:
            'Aorist: it happened, over time and through experience. Contentment is presented as acquired rather than innate, which is what makes it available to someone who does not have it yet.',
        },
        {
          term: 'autarkes',
          language: 'Greek',
          gloss: 'self-sufficient, independent of circumstances',
          significance:
            'A Stoic term Paul borrows and redirects: sufficiency grounded in Christ rather than in detachment. The borrowing is deliberate and his hearers would have noticed it.',
        },
      ],
    },
    application: {
      principle:
        'Contentment is learned through circumstance rather than possessed by temperament, and it does not require refusing help.',
      relevance:
        'Useful for a couple under financial strain who believe a Christian should not find this hard. It legitimises the difficulty while pointing somewhere.',
      interventions: [
        'Restore verse 13 to its sentence, gently; many members have built a great deal on the detached version.',
        'Use learned to normalise the struggle: Paul did not start content either.',
        'Point to verse 14 where a couple are refusing help out of pride.',
      ],
      clinicalParallels: [
        'Acceptance-based approaches to circumstances that cannot presently be changed',
        'Distinguishing acceptance from resignation',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member in real hardship is being told contentment means not seeking help, better pay or benefits they are entitled to.',
        'It would be used to require someone to be content with mistreatment rather than with material circumstances.',
      ],
      insteadSay:
        'Paul was content and still accepted help, and he thanked the people who sent it. Contentment is about circumstances, never about accepting how someone treats you.',
      requiresSafetyResources: false,
    },
    crossReferences: ['1ti-6-9', 'php-4-6', 'pro-22-7'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
]
