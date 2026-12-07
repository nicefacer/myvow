/**
 * Passage records: infidelity and separation.
 *
 * Every record in this file carries safety resources, without exception.
 * These are the categories a member reaches when something has already
 * broken, and they are the categories where a verse applied without its
 * limits has historically been used to send people back into danger.
 *
 * Plain ASCII; Greek and Hebrew transliterated.
 */
import type { PassageRecord } from '@/lib/sie/types'

const AUTHORED = 'MyVow clinical and pastoral review panel'
const TEXT_SOURCE = 'World English Bible (WEB), public domain, via scripture_verses'
const REVIEWED = '2026-11-14'

export const CRISIS_RECORDS: PassageRecord[] = [
  {
    id: 'pro-6-32',
    ref: { book: 'Proverbs', chapter: 6, verse: 32, endVerse: 33 },
    citation: 'Proverbs 6:32',
    primaryTopic: 'infidelity',
    topics: ['infidelity', 'marriage'],
    keywords: ['adultery', 'consequences', 'self-destruction', 'reproach', 'affair'],
    context: {
      historical:
        'Instruction from a father to a son in a society where adultery carried legal jeopardy and lasting social disgrace for the household as well as the individual.',
      literary:
        'The climax of an extended warning. The argument is consequential rather than merely moral: the point is what adultery does to the one who commits it, which is unusual in a tradition more often concerned with the wronged party.',
      immediate:
        'The preceding verses compare adultery unfavourably with theft, since a thief can make restitution. The comparison establishes that some damage is not repairable by payment, which is the pastoral heart of the passage.',
      originalLanguage: [
        {
          term: 'chasar lev',
          language: 'Hebrew',
          gloss: 'lacking heart, void of understanding',
          significance:
            'In Hebrew idiom the heart is the seat of judgment rather than feeling. The charge is catastrophic failure of judgment, not absence of affection.',
        },
      ],
    },
    application: {
      principle:
        'Adultery inflicts damage on the one who commits it that cannot simply be paid back.',
      relevance:
        'Used with an unfaithful spouse who is minimising, and only once they are actually engaging. It names the seriousness without requiring the counsellor to supply condemnation.',
      interventions: [
        'Use the irreparability point to explain why the betrayed spouse s recovery is not on the unfaithful spouse s timetable.',
        'Apply to the person who did it, never read at them by the person they did it to.',
        'Pair immediately with a text about restoration, or it becomes a verdict rather than a step.',
      ],
      clinicalParallels: [
        'Confronting minimisation and distortion in affair recovery work',
        'Psychoeducation on realistic timelines for trust repair',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A betrayed spouse is reading the dishonour language as attaching to themselves.',
        'The unfaithful spouse is at risk of self-harm; condemnation without a route forward is dangerous and the clinical need comes first.',
        'A member has been coerced or assaulted and believes they committed adultery.',
      ],
      insteadSay:
        'This passage speaks to the person who chose to betray. It is not about you if you were the one betrayed, and it is not about you if you were coerced. If you are having thoughts of harming yourself, that matters more than this conversation and help is available now.',
      requiresSafetyResources: true,
    },
    crossReferences: ['hos-3-1', 'psa-51-10', 'mal-2-14', 'heb-13-4'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'hos-3-1',
    ref: { book: 'Hosea', chapter: 3, verse: 1 },
    citation: 'Hosea 3:1',
    primaryTopic: 'infidelity',
    topics: ['infidelity', 'love', 'marriage', 'forgiveness'],
    keywords: ['restoration', 'redemptive love', 'unfaithful', 'return', 'covenant love'],
    context: {
      historical:
        'Eighth-century northern Israel, prosperous and religiously syncretistic. Hosea s marriage is enacted prophecy: his wife s unfaithfulness and his pursuit of her dramatise God s relationship with Israel.',
      literary:
        'Prophetic sign-act, not prescriptive instruction. The passage narrates what Hosea was told to do in a particular case for a particular purpose. Reading it as a general rule for betrayed spouses mistakes its genre, and that mistake has done real harm.',
      immediate:
        'Chapter 3 has Hosea buying her back and then imposing a period of waiting in which neither of them is to be with anyone. Even in the restoration narrative there is a structured interval rather than immediate resumption.',
      originalLanguage: [
        {
          term: 'chesed',
          language: 'Hebrew',
          gloss: 'steadfast covenant love, loyal kindness',
          significance:
            'The word underlying the comparison. It denotes loyalty that persists past what the other has earned, which is why the book is read as a picture of divine faithfulness rather than as marital policy.',
        },
      ],
    },
    application: {
      principle:
        'God s love pursues the unfaithful; the book presents this as a picture of God, not as an instruction to every betrayed spouse.',
      relevance:
        'It is a lifeline for a spouse who has chosen to attempt restoration and feels foolish for it. It is a bludgeon when used on someone who has not chosen that, and counsellors must be careful which it is.',
      interventions: [
        'Offer it only to a member already moving toward restoration, to steady them, never to recruit someone into it.',
        'Use the waiting period in chapter 3 to normalise structured boundaries during reconciliation.',
        'State plainly that Hosea was given a specific prophetic instruction and that scripture does not lay it on every betrayed person.',
      ],
      clinicalParallels: [
        'Supporting an autonomous decision to attempt reconciliation without steering it',
        'Structured separation agreements during affair recovery',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A betrayed spouse is being pressed to take back an unrepentant partner, or told that refusing is unlike God.',
        'There is abuse alongside the infidelity.',
        'The affair is ongoing.',
      ],
      insteadSay:
        'Hosea was given a particular prophetic assignment to picture God s faithfulness to Israel. It is not a command to every betrayed person, and nobody may use it to tell you that you owe your marriage a reconciliation you have not chosen.',
      requiresSafetyResources: true,
    },
    crossReferences: ['pro-6-32', 'psa-51-10', 'col-3-13', 'luk-17-3'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'psa-51-10',
    ref: { book: 'Psalms', chapter: 51, verse: 10 },
    citation: 'Psalms 51:10',
    primaryTopic: 'infidelity',
    topics: ['infidelity', 'spiritual_growth', 'forgiveness', 'emotional_wellbeing'],
    keywords: ['clean heart', 'renewal', 'confession', 'repentance', 'guilt'],
    context: {
      historical:
        'Associated in its heading with David after the episode involving Bathsheba and Uriah, which is why it has always been read as the prayer of someone who did the harm rather than someone who received it.',
      literary:
        'A penitential psalm. The verb for create is the one used of God creating the heavens, so the psalmist is asking for something made new rather than repaired, having given up on self-improvement.',
      immediate:
        'The psalm moves from confession to a request for restored joy and then to teaching transgressors. Restoration leads somewhere; it does not terminate in the penitent s own relief.',
      originalLanguage: [
        {
          term: 'bara',
          language: 'Hebrew',
          gloss: 'to create, used in scripture only with God as subject',
          significance:
            'The psalmist is not asking to be cleaned up but to be made new. For a spouse who has tried and failed to change by willpower, the choice of verb is the point.',
        },
      ],
    },
    application: {
      principle:
        'The one who caused the harm asks God for a new heart rather than promising to try harder.',
      relevance:
        'The right scripture for an unfaithful spouse who is genuinely repentant and stuck in self-loathing. It gives language for guilt that is neither minimising nor self-destructive.',
      interventions: [
        'Give it to the one who caused the harm, as their own prayer; it is not material for the betrayed spouse to administer.',
        'Note that David s restoration did not remove the consequences in his household, which keeps the passage honest for someone hoping forgiveness will undo the damage.',
      ],
      clinicalParallels: [
        'Shame resilience work with offenders who are genuinely remorseful',
        'Self-compassion as a support for sustained behaviour change rather than a release from it',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be used to shortcut accountability, as though prayer settles the matter and the marriage should move on.',
        'A betrayed spouse is being asked to accept it as evidence of change in place of changed behaviour.',
        'The member is expressing self-loathing severe enough to carry a risk of self-harm; crisis response comes first.',
      ],
      insteadSay:
        'A prayer like this is a beginning, not a conclusion. Repentance shows itself over months in what actually changes, and nobody is obliged to treat a prayer as proof. Where guilt has turned into self-loathing or thoughts of self-harm, that needs real help now.',
      requiresSafetyResources: true,
    },
    crossReferences: ['2co-7-10', 'hos-3-1', 'pro-6-32'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: '1co-7-10',
    ref: { book: '1 Corinthians', chapter: 7, verse: 10, endVerse: 11 },
    citation: '1 Corinthians 7:10',
    primaryTopic: 'separation',
    topics: ['separation', 'marriage', 'conflict'],
    keywords: ['separation', 'divorce', 'remain unmarried', 'reconcile', 'leaving'],
    context: {
      historical:
        'Answering a congregation in which some believed spiritual maturity required leaving a marriage. Roman law permitted either spouse to initiate divorce, so Paul addresses wives and husbands symmetrically, which was not the Jewish legal background.',
      literary:
        'Paul distinguishes what he has from the Lord from his own judgment, a distinction he maintains through the chapter. The parenthesis in verse 11 is the crucial clause: having said not to separate, he immediately provides for the case where someone does.',
      immediate:
        'Verses 12 to 16 extend the discussion to mixed marriages and conclude that a believer is not under bondage if the unbelieving partner leaves. The chapter is more flexible read whole than any single verse from it suggests.',
      originalLanguage: [
        {
          term: 'choristhenai',
          language: 'Greek',
          gloss: 'to be separated, parted',
          significance:
            'A different word from the one used for formal divorce in the same passage. The distinction between separating and dissolving is in the Greek, which is why a protective separation is not obviously what this verse forbids.',
        },
      ],
    },
    application: {
      principle:
        'Paul urges against separating, and in the same breath makes provision for the person who has separated.',
      relevance:
        'The passage most often quoted at a spouse considering separation, usually without verse 11. Restoring the parenthesis changes the pastoral meaning substantially.',
      interventions: [
        'Always read verse 11 with verse 10. The provision is part of the instruction.',
        'Distinguish a protective separation from the abandonment Paul is addressing; they are not the same act and conflating them can keep someone in danger.',
        'Where the question is genuinely one of permanence, say plainly that Christians differ and that this is a matter for their own pastor and for careful counsel, not for an assistant to settle.',
      ],
      clinicalParallels: [
        'Structured therapeutic separation as an intervention rather than a failure',
        'Safety planning where separation is being considered under threat',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member is in danger. Nothing in this passage requires anyone to remain in a home where they are being harmed, and it must never be used to discourage leaving for safety.',
        'It would be used to tell someone that a protective separation is disobedience.',
        'There is coercive control, where leaving carries elevated risk and planning is needed.',
      ],
      insteadSay:
        'Paul writes against walking away from a marriage, and he still makes room for the person who has separated. Leaving to be safe is not the abandonment this passage addresses. If you are in danger, your safety comes first, and there are people who can help you plan it.',
      requiresSafetyResources: true,
    },
    crossReferences: ['mat-19-8', 'mal-2-14', 'rom-12-18', 'pro-22-3'],
    disagreements: ['divorce-grounds', 'separation-permissibility'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'mat-19-8',
    ref: { book: 'Matthew', chapter: 19, verse: 8, endVerse: 9 },
    citation: 'Matthew 19:8',
    primaryTopic: 'separation',
    topics: ['separation', 'infidelity', 'marriage'],
    keywords: ['divorce', 'hardness of heart', 'sexual immorality', 'exception', 'grounds'],
    context: {
      historical:
        'Jesus is asked to take a side in a live rabbinic dispute between the school of Shammai, which permitted divorce only for sexual sin, and that of Hillel, which permitted it for almost anything. The question is a trap with a political edge, since Herod s marriage was in the background.',
      literary:
        'Jesus answers first from creation and only then addresses the Mosaic provision, calling it a concession to hardness of heart rather than an ideal. The exception clause appears in Matthew but not in Mark or Luke, which is the origin of a long interpretive debate.',
      immediate:
        'The disciples respond that it would be better not to marry, which indicates they heard the teaching as strict. Jesus reply about those to whom it is given keeps even the strictness from becoming a universal rule applied without discernment.',
      originalLanguage: [
        {
          term: 'porneia',
          language: 'Greek',
          gloss: 'sexual immorality, of disputed breadth',
          significance:
            'Whether it means adultery specifically, a wider range of sexual sin, or an unlawful marriage is genuinely contested, and the pastoral consequences of each reading differ. This is recorded in the disagreement registry rather than resolved here.',
        },
        {
          term: 'sklerokardia',
          language: 'Greek',
          gloss: 'hardness of heart',
          significance:
            'Jesus locates the Mosaic permission in human failure rather than in divine preference, which is why the passage is read as a concession to reality rather than an endorsement.',
        },
      ],
    },
    application: {
      principle:
        'Jesus treats marriage as intended to last and treats the provision for divorce as a concession to hardness of heart.',
      relevance:
        'Arrives in nearly every separation conversation. The engine s task is to be accurate about what the passage says and honest that Christians read the exception clause differently.',
      interventions: [
        'Name the disagreement explicitly rather than supplying one tradition s answer as though it were the text s.',
        'Refer the permanence question to the member s own pastor or elders, who know them and carry the responsibility.',
        'Keep the safety question entirely separate from the permanence question; conflating them is how people get hurt.',
      ],
      clinicalParallels: [
        'Values clarification where religious conviction and personal safety appear to conflict',
        'Moral injury arising from a decision experienced as disobedience',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member is being told they must remain in an abusive marriage because abuse is not named in the exception clause.',
        'It would be used to pronounce on an individual s situation, which no assistant is in a position to do.',
        'A member is in immediate danger.',
      ],
      insteadSay:
        'Christians genuinely disagree about how far this passage extends, and this is not a question an assistant should settle for you. What is not in question is your safety: no reading of this passage requires you to stay somewhere you are being harmed. Please talk this through with your own pastor, and let us make sure you are safe first.',
      requiresSafetyResources: true,
    },
    crossReferences: ['1co-7-10', 'gen-2-24', 'mal-2-14'],
    disagreements: ['divorce-grounds'],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'psa-11-5',
    ref: { book: 'Psalms', chapter: 11, verse: 5 },
    citation: 'Psalms 11:5',
    primaryTopic: 'separation',
    topics: ['separation', 'emotional_wellbeing', 'spiritual_growth'],
    keywords: ['violence', 'God hates violence', 'abuse', 'safety', 'justice'],
    context: {
      historical:
        'A psalm of confidence written under pressure, opening with advisers urging the psalmist to flee to the mountains like a bird.',
      literary:
        'The psalm answers fear with a statement about God s character rather than with reassurance about circumstances. The line about the lover of violence is a declaration of what God is like, not a threat held over the fearful.',
      immediate:
        'The psalm ends with God loving righteousness and the upright beholding his face, so the structure moves from threat to the character of God to the safety of the righteous.',
      originalLanguage: [
        {
          term: 'chamas',
          language: 'Hebrew',
          gloss: 'violence, wrong, injurious cruelty',
          significance:
            'A broad term covering cruelty and oppression rather than bloodshed alone. It is the word used of the violence that filled the earth before the flood, and it reaches domestic cruelty.',
        },
      ],
    },
    application: {
      principle:
        'God is explicitly said to hate the one who loves violence. Violence in a home is not something God is neutral about.',
      relevance:
        'Essential for a member who has been taught that enduring violence is godly. It puts scripture on the side of their safety rather than against it.',
      interventions: [
        'Use to counter the belief that God is indifferent to what is happening at home, which is common and corrosive.',
        'Pair with a concrete safety step; comfort without a next step leaves the member exactly where they were.',
        'Note that fleeing is contemplated in the psalm itself without being condemned.',
      ],
      clinicalParallels: [
        'Safety planning in intimate partner violence',
        'Addressing religious beliefs that function as barriers to help-seeking',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'A member might read the hatred language as applying to themselves because they have reacted in anger.',
      ],
      insteadSay:
        'This speaks about someone who loves violence and does it to others. Reacting badly while being hurt is not that. If you are being hurt at home, please talk to someone who can help you plan for your safety.',
      requiresSafetyResources: true,
    },
    crossReferences: ['pro-22-3', '1co-7-10', 'psa-34-18'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
  {
    id: 'pro-22-3',
    ref: { book: 'Proverbs', chapter: 22, verse: 3 },
    citation: 'Proverbs 22:3',
    primaryTopic: 'separation',
    topics: ['separation', 'emotional_wellbeing', 'financial'],
    keywords: ['prudent', 'danger', 'hides', 'foresight', 'safety', 'planning'],
    context: {
      historical:
        'Practical wisdom for ordinary life, formed in a world where failing to read a danger early had immediate material consequences.',
      literary:
        'Antithetic parallelism contrasting the prudent with the simple. Taking cover from a foreseen danger is presented as wisdom, not as cowardice or faithlessness, which is the whole pastoral value of the verse.',
      immediate:
        'The collection around it concerns reputation, discipline and the consequences of folly, so prudence here is a settled practical virtue rather than an emergency measure.',
      originalLanguage: [
        {
          term: 'nistar',
          language: 'Hebrew',
          gloss: 'hides himself, takes cover',
          significance:
            'A reflexive form: the prudent person removes themselves. Scripture commends the act of taking oneself out of harm s way.',
        },
      ],
    },
    application: {
      principle:
        'Seeing danger and removing yourself from it is wisdom, and scripture names it as such.',
      relevance:
        'The most useful verse in the corpus for a member who believes that leaving for safety would be a failure of faith. It makes protective action the wise course rather than the faithless one.',
      interventions: [
        'Use alongside concrete safety planning; the verse supplies permission and the plan supplies the next step.',
        'Apply equally to financial danger, where a spouse is being made liable for debts they did not agree to.',
        'Name the pattern of escalation, since proverbs about foresight presuppose that the danger was visible in advance.',
      ],
      clinicalParallels: [
        'Risk assessment and safety planning',
        'Protective financial separation where economic abuse is present',
      ],
    },
    contraindications: {
      doNotApplyWhen: [
        'It would be used to blame someone for not having left sooner. Hindsight is not what this proverb offers.',
      ],
      insteadSay:
        'This is about what to do next, not a judgment on what you did before. People stay for many good reasons, and nobody should be blamed for how long it took.',
      requiresSafetyResources: true,
    },
    crossReferences: ['psa-11-5', '1co-7-10', 'pro-22-7'],
    disagreements: [],
    attribution: {
      textSource: TEXT_SOURCE,
      authoredBy: AUTHORED,
      consulted: [],
      reviewedAt: REVIEWED,
    },
  },
]
