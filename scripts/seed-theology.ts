/**
 * Seeds the comparison corpus with traditions and one worked question.
 *
 * Idempotent, by slug, so it can be re-run after an edit. It creates no
 * sources and no holders: a holder must point at a real work somebody can go
 * and read, and inventing a citation to make a demo look fuller would be
 * exactly the dishonesty this feature exists to remove. The seeded question
 * therefore comes back with positions, claims, arguments and verified
 * scripture, and says plainly that nobody reachable is recorded as holding
 * each view -- which is the truth until a real lecture, debate or sermon is
 * registered and a curator attributes it.
 *
 * The positions and arguments below are summaries of readings that are
 * genuinely held and genuinely argued in print. They are stated in each
 * position's own terms rather than an opponent's: a brief that describes every
 * view but one in language that view would reject is advocacy with footnotes.
 *
 *   npm run theology:seed
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { normaliseCitation, formatCitation } from '../src/lib/scripture/citations'

const prisma = new PrismaClient()

/**
 * Traditions, as labels rather than gates.
 *
 * Deliberately broad and deliberately not only the Restoration Movement. The
 * engine compares across these, so a corpus holding one tradition is a corpus
 * that cannot do its job.
 */
const TRADITIONS: Array<{ slug: string; name: string; family: string | null }> = [
  { slug: 'churches-of-christ', name: 'Churches of Christ', family: 'Restoration Movement' },
  { slug: 'christian-churches', name: 'Christian Churches / Churches of Christ', family: 'Restoration Movement' },
  { slug: 'disciples-of-christ', name: 'Christian Church (Disciples of Christ)', family: 'Restoration Movement' },
  { slug: 'reformed-baptist', name: 'Reformed Baptist', family: 'Baptist' },
  { slug: 'southern-baptist', name: 'Southern Baptist', family: 'Baptist' },
  { slug: 'presbyterian-reformed', name: 'Presbyterian and Reformed', family: 'Reformed' },
  { slug: 'anglican', name: 'Anglican', family: 'Anglican' },
  { slug: 'methodist-wesleyan', name: 'Methodist and Wesleyan', family: 'Methodist' },
  { slug: 'pentecostal', name: 'Pentecostal', family: 'Pentecostal' },
  { slug: 'lutheran', name: 'Lutheran', family: 'Lutheran' },
  { slug: 'roman-catholic', name: 'Roman Catholic', family: 'Catholic' },
  { slug: 'eastern-orthodox', name: 'Eastern Orthodox', family: 'Orthodox' },
  { slug: 'non-denominational', name: 'Non-denominational evangelical', family: null },
]

interface SeedEvidence {
  kind: 'SCRIPTURE' | 'INTERPRETATION' | 'INFERENCE' | 'LEXICAL' | 'TRADITION'
  citations: string[]
  argument: string
}

interface SeedPosition {
  slug: string
  label: string
  claim: string
  summary: string
  /** Null where the position genuinely cuts across traditions, which is usual. */
  traditionSlug: string | null
  evidence: SeedEvidence[]
}

interface SeedQuestion {
  slug: string
  title: string
  summary: string
  anchorCitations: string[]
  sharedConvictions: string[]
  openDisagreements: string[]
  positions: SeedPosition[]
}

const QUESTIONS: SeedQuestion[] = [
  {
    slug: 'divorce-and-remarriage',
    title: 'What is the biblical position on divorce and remarriage?',
    summary:
      'A subject on which people who hold the same view of the authority of Scripture have long read the same texts differently. The dispute is not usually about whether Jesus spoke on it, but about what the exception in Matthew 19:9 permits, and whether 1 Corinthians 7:15 adds a second ground.',
    anchorCitations: [
      'Matthew 19:3',
      'Matthew 19:6',
      'Matthew 19:9',
      'Matthew 5:32',
      'Mark 10:11',
      'Luke 16:18',
      'Romans 7:2',
      '1 Corinthians 7:10',
      '1 Corinthians 7:11',
      '1 Corinthians 7:15',
      '1 Corinthians 7:39',
      'Malachi 2:16',
    ],
    sharedConvictions: [
      'Marriage is instituted by God and is not a private arrangement the parties may dissolve at will.',
      'Jesus treats the Genesis account as normative for the question, not merely as history.',
      'Divorce is never presented in Scripture as a good, even where it is presented as permitted.',
      'A congregation owes pastoral care to people on every side of this, including those whose marriages ended before they believed.',
    ],
    openDisagreements: [
      'Whether the exception in Matthew 19:9 permits the innocent party to remarry, or only to separate.',
      'Whether 1 Corinthians 7:15 adds desertion by an unbeliever as a second ground, or addresses only the believer not being obliged to pursue a departing spouse.',
      'What "porneia" covers in Matthew 19:9, and whether the scope of the word settles anything the rest of the passage leaves open.',
      'How a congregation should receive someone whose remarriage it believes Scripture did not permit.',
    ],
    positions: [
      {
        slug: 'exception-clause-permits-remarriage',
        label: 'The exception clause permits remarriage',
        claim:
          'Sexual immorality is a ground for divorce, and the innocent party is free to remarry.',
        summary:
          'The most widely held reading in the Restoration Movement and across much of evangelical Protestantism. Matthew records an exception; an exception to a prohibition on remarriage permits remarriage in the case excepted, or it is not an exception to anything.',
        traditionSlug: null,
        evidence: [
          { kind: 'SCRIPTURE', citations: ['Matthew 19:9'], argument: '' },
          { kind: 'SCRIPTURE', citations: ['Matthew 5:32'], argument: '' },
          {
            kind: 'INTERPRETATION',
            citations: ['Matthew 19:9'],
            argument:
              'The sentence prohibits divorcing and remarrying, and then names one case in which it does not apply. The exception modifies the whole prohibition, including the remarriage, because that is what the sentence is about.',
          },
          {
            kind: 'INFERENCE',
            citations: ['Matthew 19:9', 'Matthew 5:32'],
            argument:
              'Matthew records the exception twice, in two separate discourses. A qualification repeated in two settings is part of the teaching rather than an aside.',
          },
          {
            kind: 'LEXICAL',
            citations: ['Matthew 19:9'],
            argument:
              'The clause is "except for porneia", a term covering sexual immorality broadly rather than a narrow technical offence, so the ground named is the breach of the marriage itself.',
          },
        ],
      },
      {
        slug: 'exception-permits-separation-only',
        label: 'The exception permits separation, not remarriage',
        claim:
          'A marriage is not dissolved by divorce, so remarriage while the first spouse lives is adultery in every case.',
        summary:
          'Held by a serious minority in Churches of Christ and by others elsewhere, and the historic position of several traditions. The exception addresses the putting away, not the remarriage; Mark and Luke record the saying with no exception at all.',
        traditionSlug: null,
        evidence: [
          { kind: 'SCRIPTURE', citations: ['Mark 10:11'], argument: '' },
          { kind: 'SCRIPTURE', citations: ['Luke 16:18'], argument: '' },
          { kind: 'SCRIPTURE', citations: ['Romans 7:2'], argument: '' },
          {
            kind: 'INTERPRETATION',
            citations: ['Matthew 19:9'],
            argument:
              'The exception attaches to the putting away. It says when a man may put his wife away without sin; it does not say that doing so leaves him free to marry another.',
          },
          {
            kind: 'INTERPRETATION',
            citations: ['Mark 10:11', 'Luke 16:18'],
            argument:
              'Mark and Luke record the saying with no exception. If the exception created a right to remarry, two of the three accounts would be stating the rule in a form that misleads.',
          },
          {
            kind: 'INFERENCE',
            citations: ['Romans 7:2', '1 Corinthians 7:39'],
            argument:
              'Paul twice marks death, not divorce, as what frees a wife to marry again. A ground for remarriage that Paul never names where he names the one he knows is an argument from silence in the wrong direction.',
          },
          {
            kind: 'INTERPRETATION',
            citations: ['Matthew 19:6'],
            argument:
              'What God joined, let no man separate. A human decree does not undo a divine act, so the bond survives the decree.',
          },
        ],
      },
      {
        slug: 'desertion-as-a-second-ground',
        label: 'Desertion by an unbeliever is a second ground',
        claim:
          'Alongside sexual immorality, desertion by an unbelieving spouse frees the believer, who may remarry.',
        summary:
          'The reading behind what is often called the Pauline privilege, held across much of the Reformed tradition and by others. Paul addresses a case Jesus did not, and says the deserted believer is not under bondage.',
        traditionSlug: 'presbyterian-reformed',
        evidence: [
          { kind: 'SCRIPTURE', citations: ['1 Corinthians 7:15'], argument: '' },
          {
            kind: 'INTERPRETATION',
            citations: ['1 Corinthians 7:15'],
            argument:
              '"Not under bondage" is a release from the marriage obligation itself, not merely permission to stop pursuing a spouse who has gone.',
          },
          {
            kind: 'INFERENCE',
            citations: ['1 Corinthians 7:10', '1 Corinthians 7:11', '1 Corinthians 7:15'],
            argument:
              'Paul distinguishes what he has from the Lord, for two believers, from what he says about a mixed marriage. The distinction is the point: he is addressing a case the Lord\'s saying did not cover.',
          },
          {
            kind: 'LEXICAL',
            citations: ['1 Corinthians 7:15'],
            argument:
              'The verb translated "is not under bondage" is used elsewhere of being bound to an obligation, and its negation is a release from that obligation rather than a statement of feeling.',
          },
        ],
      },
      {
        slug: 'repentance-and-present-standing',
        label: 'The question is present repentance, not the history',
        claim:
          'Whatever Scripture permitted at the time, a remarriage already entered is to be received as a marriage, and the call is repentance and faithfulness from here.',
        summary:
          'A pastoral position argued by people who hold a range of views on the exegesis. It does not claim the earlier divorce was permitted; it denies that the remedy is to end a second marriage and the obligations inside it.',
        traditionSlug: null,
        evidence: [
          {
            kind: 'INFERENCE',
            citations: ['1 Corinthians 7:11'],
            argument:
              'Paul tells a separated wife to remain unmarried or be reconciled, and then addresses people as they are rather than unwinding their circumstances. The apostolic pattern is to call people forward from where they stand.',
          },
          {
            kind: 'INTERPRETATION',
            citations: ['Malachi 2:16'],
            argument:
              'The prophet\'s complaint is against the treachery of putting away a wife, which tells against adding a second putting away as the remedy for the first.',
          },
          {
            kind: 'TRADITION',
            citations: [],
            argument:
              'Congregations across several traditions have received remarried members without ruling on the earlier divorce, treating the matter as settled by repentance rather than by reversal.',
          },
        ],
      },
    ],
  },
]

/**
 * Keeps only the citations the verse corpus can vouch for.
 *
 * The seed is written from memory of where these arguments go; the corpus is
 * what decides whether a reference exists. A citation with no row is dropped
 * with a warning rather than stored, so the seeded question never claims a
 * verified reference it does not have.
 */
async function verified(citations: string[]): Promise<string[]> {
  if (citations.length === 0) return []
  const parsed = citations
    .map((c) => normaliseCitation(c))
    .filter((c): c is NonNullable<ReturnType<typeof normaliseCitation>> => c !== null)

  const rows = await prisma.scriptureVerse.findMany({
    where: {
      translation: 'WEB',
      OR: parsed.map((c) => ({ book: c.book, chapter: c.chapter, verse: c.verse })),
    },
    select: { book: true, chapter: true, verse: true },
  })
  const present = new Set(rows.map((r) => formatCitation(r)))

  const kept: string[] = []
  for (const citation of parsed.map(formatCitation)) {
    if (present.has(citation)) kept.push(citation)
    else console.warn(`  (dropped, not in the corpus) ${citation}`)
  }
  return kept
}

async function main(): Promise<void> {
  const verseCount = await prisma.scriptureVerse.count({ where: { translation: 'WEB' } })
  if (verseCount === 0) {
    // Not fatal: the questions and positions are still worth seeding. But a
    // brief with no verified scripture in it is half a brief, so say so.
    console.warn(
      'The verse corpus is empty. Run `npm run scripture:seed` first, or every citation below will be dropped.'
    )
  }

  console.log(`Seeding ${TRADITIONS.length} traditions...`)
  for (const tradition of TRADITIONS) {
    await prisma.theologicalTradition.upsert({
      where: { slug: tradition.slug },
      create: tradition,
      update: { name: tradition.name, family: tradition.family },
    })
  }

  for (const question of QUESTIONS) {
    console.log(`Seeding question "${question.slug}"...`)
    const anchors = await verified(question.anchorCitations)

    const row = await prisma.theologicalQuestion.upsert({
      where: { slug: question.slug },
      create: {
        slug: question.slug,
        title: question.title,
        summary: question.summary,
        // Platform-curated, so no churchId: every tenant reads it.
        visibility: 'SHARED_RESEARCH',
        status: 'PUBLISHED',
        sharedConvictions: question.sharedConvictions,
        openDisagreements: question.openDisagreements,
        anchorCitations: anchors,
      },
      update: {
        title: question.title,
        summary: question.summary,
        status: 'PUBLISHED',
        sharedConvictions: question.sharedConvictions,
        openDisagreements: question.openDisagreements,
        anchorCitations: anchors,
      },
      select: { id: true },
    })

    for (const [index, position] of question.positions.entries()) {
      const traditionId = position.traditionSlug
        ? (
            await prisma.theologicalTradition.findUnique({
              where: { slug: position.traditionSlug },
              select: { id: true },
            })
          )?.id ?? null
        : null

      const saved = await prisma.theologicalPosition.upsert({
        where: { questionId_slug: { questionId: row.id, slug: position.slug } },
        create: {
          questionId: row.id,
          slug: position.slug,
          label: position.label,
          claim: position.claim,
          summary: position.summary,
          traditionId,
          sortOrder: index,
        },
        update: {
          label: position.label,
          claim: position.claim,
          summary: position.summary,
          traditionId,
          sortOrder: index,
        },
        select: { id: true },
      })

      // Evidence is replaced rather than upserted: the rows have no natural
      // key, and an edit to the seed should not leave the previous wording
      // beside the new one. Holder attributions are NOT touched -- they point
      // at real works a curator added, and the seed has no business removing
      // somebody's research.
      await prisma.positionEvidence.deleteMany({
        where: { positionId: saved.id, holderId: null },
      })

      for (const [order, evidence] of position.evidence.entries()) {
        const citations = await verified(evidence.citations)
        // A SCRIPTURE row with no verified citation has nothing to show: its
        // content IS the verse. Skipped rather than stored empty.
        if (evidence.kind === 'SCRIPTURE' && citations.length === 0) continue

        await prisma.positionEvidence.create({
          data: {
            positionId: saved.id,
            holderId: null,
            kind: evidence.kind,
            citations,
            argument: evidence.argument,
            citationsVerifiedAt: citations.length === evidence.citations.length ? new Date() : null,
            sortOrder: order,
          },
        })
      }
    }
  }

  console.log('Done. No sources or holders were created: an attribution needs a real work behind it.')
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
