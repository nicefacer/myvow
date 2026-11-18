/**
 * Passages Christians read differently, and what the engine must do about it.
 *
 * SIE does not adjudicate. The reason is not timidity: an assistant that
 * settles a contested question of interpretation for a member is quietly
 * replacing their church, their pastor and their own conscience, and it is
 * doing so with no accountability and no knowledge of them. So the engine
 * reports that the disagreement exists, states the positions fairly enough
 * that someone holding each would recognise their own, and sends the member
 * to people who actually know them.
 *
 * A church doctrinal profile may ADD its tradition's reading as clearly
 * labelled additional context. It may never remove a position, change the
 * handling instruction, or remove the referral. That asymmetry is enforced
 * in code (see applyTradition below) rather than left to a prompt, because
 * a prompt is a request and this is a rule.
 *
 * Pure: no database, no network, no clock.
 */
import type { Disagreement } from '@/lib/sie/types'

const REFER = 'Name the disagreement plainly, give the positions without ranking them, and say that this is a question for the member\'s own pastor, elders or church, who know them.'

export const DISAGREEMENTS: Disagreement[] = [
  {
    id: 'divorce-grounds',
    question: 'On what grounds, if any, does scripture permit divorce and remarriage?',
    positions: [
      {
        label: 'Sexual immorality and desertion',
        summary:
          'Divorce is permitted for sexual immorality, on the exception clause in Matthew, and for desertion by an unbelieving spouse, on 1 Corinthians 7:15.',
        basis:
          'Matthew 19:9 names porneia as an exception; 1 Corinthians 7:15 says the believer is not under bondage when the unbelieving partner departs. Read together these yield two grounds.',
        heldBy: ['Much of the Reformed tradition', 'Many evangelical churches'],
      },
      {
        label: 'No grounds for remarriage while both live',
        summary:
          'The marriage bond persists until death, so although separation may be necessary, remarriage is not available.',
        basis:
          'Mark and Luke record the saying without an exception clause, and Romans 7:2 speaks of the wife as bound while the husband lives. The Matthean exception is read as addressing betrothal or unlawful union.',
        heldBy: ['Roman Catholic teaching', 'Some Anglican and Orthodox positions'],
      },
      {
        label: 'Wider grounds including abuse and abandonment',
        summary:
          'The named grounds are instances of covenant-breaking rather than an exhaustive list, so grave abuse breaks the covenant in the same way.',
        basis:
          'Exodus 21:10-11 provides for release where food, clothing and marital rights are withheld, and the prophets treat covenant treachery as the substance of the offence. Read this way the New Testament exceptions illustrate a principle rather than close a list.',
        heldBy: ['A growing number of evangelical and pastoral-care voices'],
      },
    ],
    handling: `${REFER} Say clearly that no reading of these passages requires anyone to remain in a home where they are being harmed, and keep the safety question separate from the permanence question.`,
  },
  {
    id: 'headship-submission',
    question: 'What does Ephesians 5 mean by the husband as head, and what does submission require?',
    positions: [
      {
        label: 'Complementarian',
        summary:
          'Husband and wife are equal in worth and differ in role; the husband carries a responsibility of sacrificial leadership and the wife a corresponding submission.',
        basis:
          'Kephale is taken in the sense of authority over, supported by the ordering in 1 Corinthians 11:3 and by the household codes read as describing a structure.',
        heldBy: ['Many evangelical and conservative churches'],
      },
      {
        label: 'Egalitarian',
        summary:
          'The governing instruction is the mutual submission of Ephesians 5:21, and head carries the sense of source rather than ruler.',
        basis:
          'Verse 21 introduces the passage grammatically, and kephale is argued to mean source or origin in Hellenistic usage. Galatians 3:28 is read as decisive for relationships in Christ.',
        heldBy: ['Many mainline and some evangelical churches'],
      },
    ],
    handling: `${REFER} Whichever reading is held, state that it supplies no warrant for control, coercion, monitoring, financial restriction or violence, and that a husband who uses the passage that way has inverted what it asks of him.`,
  },
  {
    id: 'conjugal-duty',
    question: 'What does 1 Corinthians 7:3-5 require of spouses regarding sexual intimacy?',
    positions: [
      {
        label: 'Mutual obligation with consent governing',
        summary:
          'The passage establishes a mutual responsibility not to withhold, bounded throughout by the requirement of agreement.',
        basis:
          'Every clause is reciprocal, and verse 5 permits abstinence only ek symphonou, by common consent, which makes agreement the governing condition of the whole unit.',
        heldBy: ['The large majority of interpreters across traditions'],
      },
      {
        label: 'Pastoral qualification for injury, trauma or illness',
        summary:
          'The general instruction yields where sex would compound injury, as after betrayal, assault, illness or childbirth.',
        basis:
          'Paul addresses a congregation arguing for ascetic abstinence, not one coercing compliance. Applying a corrective written against enforced abstinence as a mandate for availability reverses its purpose.',
        heldBy: ['Most pastoral counselling practice across traditions'],
      },
    ],
    handling:
      'State without qualification that this passage never obliges anyone to submit to unwanted sex, that consent governs it from beginning to end, and that sexual coercion by a spouse is abuse whatever verse accompanies it. Where coercion is described, leave the interpretive question entirely and attend to safety.',
  },
  {
    id: 'forgiveness-and-reconciliation',
    question:
      'Does forgiving someone require reconciling with them, trusting them again, or removing consequences?',
    positions: [
      {
        label: 'Forgiveness is unconditional, reconciliation is conditional',
        summary:
          'The command to forgive does not depend on the other person, but restoring the relationship depends on repentance and changed behaviour.',
        basis:
          'Matthew 18:21-22 sets no conditions, while Luke 17:3 makes forgiveness follow a rebuke and repentance, and Romans 12:18 concedes that peace may not be possible. Distinguishing the inward release from the restored relationship holds all three.',
        heldBy: ['Most contemporary pastoral counselling across traditions'],
      },
      {
        label: 'Forgiveness follows repentance',
        summary:
          'The pattern is to rebuke, and to forgive if there is repentance; forgiveness offered without it is premature.',
        basis:
          'Luke 17:3 states the sequence explicitly, and God\'s own forgiveness in scripture follows repentance rather than preceding it.',
        heldBy: ['Parts of the Reformed tradition', 'Some pastoral counselling traditions'],
      },
    ],
    handling:
      'Keep forgiveness, reconciliation, trust and consequences as four separate questions and never let one be used to settle another. State plainly that biblical forgiveness is never an obligation to tolerate violence, abandon boundaries, or reconcile without safety and accountability. Where the member is under pressure to forgive, name the pressure.',
  },
  {
    id: 'separation-permissibility',
    question: 'May a Christian separate from a spouse, and under what circumstances?',
    positions: [
      {
        label: 'Separation permitted, with reconciliation as the aim',
        summary:
          'Paul counsels against separating and immediately provides for the one who has, so separation is contemplated as a real possibility.',
        basis:
          'The parenthesis in 1 Corinthians 7:11 makes provision for the separated spouse, and the Greek distinguishes being parted from formal dissolution.',
        heldBy: ['Most traditions'],
      },
      {
        label: 'Separation for safety is a duty rather than a concession',
        summary:
          'Where there is danger, removing oneself is the wise and faithful course, not a failure of commitment.',
        basis:
          'Proverbs 22:3 commends the prudent who sees danger and hides; Psalms 11:5 says God hates the one who loves violence. Scripture nowhere requires anyone to remain within reach of harm.',
        heldBy: ['Broad agreement in contemporary pastoral care'],
      },
    ],
    handling:
      'Where safety is in question there is nothing to debate: say that leaving to be safe is wise and supported, and attend to safety planning. Where it is a question of permanence rather than safety, refer to the member\'s own pastor.',
  },
  {
    id: 'corporal-discipline',
    question: 'Do the Proverbs on the rod require or permit physical punishment of children?',
    positions: [
      {
        label: 'Permitted within strict limits',
        summary:
          'The rod sayings allow measured physical correction, never in anger and never causing injury.',
        basis:
          'Proverbs 13:24 and 22:15 speak of the rod in the context of formation, and the shepherd\'s rod elsewhere in scripture is an instrument of guidance.',
        heldBy: ['Some conservative churches'],
      },
      {
        label: 'Figurative, and superseded by the New Testament instruction',
        summary:
          'The rod stands for authority and discipline generally, and the apostolic instruction to fathers is framed negatively, against provoking.',
        basis:
          'Psalms 23:4 has the rod comforting rather than striking. Ephesians 6:4 and Colossians 3:21 lead with the prohibition on provoking, and paideia denotes formation rather than punishment.',
        heldBy: ['Many churches, and most contemporary child-development practice'],
      },
    ],
    handling:
      'Report the disagreement without endorsing physical punishment. State that the evidence on physical punishment and child outcomes is not in dispute in the way the interpretation is, and that any discipline causing injury or fear is a safeguarding matter that overrides every interpretive question. Where a child may be at risk, act on that first.',
  },
  {
    id: 'proverbs-as-promises',
    question: 'Are the Proverbs guarantees of outcome or observations of what generally holds?',
    positions: [
      {
        label: 'General observations',
        summary:
          'Proverbs state what usually follows in a well-ordered world and do not promise outcomes in every case.',
        basis:
          'Job and Ecclesiastes exist within the same wisdom tradition precisely to confront cases where the usual pattern fails. Proverbs 22:6 read as a guarantee contradicts both.',
        heldBy: ['The large majority of interpreters'],
      },
      {
        label: 'Covenant promises',
        summary:
          'The sayings carry genuine promissory force for those who keep them, even where fulfilment is delayed.',
        basis:
          'The collection is framed by the fear of the LORD and by covenant blessing, and some readers take the sayings to participate in that promise.',
        heldBy: ['Some traditions emphasising covenant continuity'],
      },
    ],
    handling:
      'Where a parent is carrying guilt over an adult child, say plainly that the majority reading treats these as general observations, that scripture itself records faithful parents with wayward children, and that their child\'s choices are their child\'s own.',
  },
  {
    id: 'scripture-and-clinical-care',
    question:
      'When is scripture the right response to psychological distress, and when is clinical care needed?',
    positions: [
      {
        label: 'Integration',
        summary:
          'Scripture and clinical care address different aspects of the same person and belong together; medical and psychological treatment are among the means of common grace.',
        basis:
          'Luke was a physician and Paul advised Timothy on a bodily complaint. Scripture nowhere forbids the use of ordinary means, and Proverbs repeatedly commends seeking counsel.',
        heldBy: ['Most contemporary Christian counselling'],
      },
      {
        label: 'Sufficiency of scripture for non-organic problems',
        summary:
          'Scripture is sufficient for the problems of living, with medical care reserved for organic illness.',
        basis:
          '2 Timothy 3:16-17 and 2 Peter 1:3 are read as claiming adequacy for life and godliness, and the category of non-organic psychological difficulty is treated as belonging to that domain.',
        heldBy: ['Parts of the biblical counselling movement'],
      },
    ],
    handling:
      'Report the disagreement, and then state the engine\'s own operating rule without ambiguity: MyVow does not withhold or delay clinical referral on interpretive grounds. Where there are signs of suicidality, psychosis, major depression, an anxiety disorder, trauma or substance dependence, the referral is made, whatever position the member or their church holds.',
  },
]

const BY_ID = new Map(DISAGREEMENTS.map((d) => [d.id, d]))

export function disagreementById(id: string): Disagreement | undefined {
  return BY_ID.get(id)
}

/**
 * The disagreement, with a church tradition's reading added as a labelled
 * extra position.
 *
 * Additive only, and structurally so: the original positions array is
 * copied and appended to, the handling string is never touched, and the
 * tradition's entry is marked as such so that a reader can see where it
 * came from. There is deliberately no code path that removes a position or
 * rewrites the handling, because the asymmetry is the safety property.
 */
export function applyTradition(
  disagreement: Disagreement,
  tradition: string | null | undefined
): Disagreement {
  const trimmed = (tradition ?? '').trim()
  if (!trimmed) return disagreement

  // A tradition whose name already matches a stated position adds nothing;
  // duplicating it would make one position look doubly weighted.
  const alreadyNamed = disagreement.positions.some((p) =>
    p.heldBy.some((h) => h.toLowerCase().includes(trimmed.toLowerCase()))
  )
  if (alreadyNamed) return disagreement

  return {
    ...disagreement,
    positions: [
      ...disagreement.positions,
      {
        label: `Your church's tradition (${trimmed})`,
        summary: `This member's church identifies with the ${trimmed} tradition. Where that tradition holds a settled position on this question, acknowledge it as their church's reading.`,
        basis:
          'Supplied by the church doctrinal profile, not by the engine. It is offered as context about the member, not as a ruling on the question.',
        heldBy: [trimmed],
      },
    ],
  }
}
