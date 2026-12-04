/**
 * Turns retrieved passages into prompt context.
 *
 * Two rules shape the wording, and both are liability rather than style.
 *
 * Passages are quoted and attributed, never blended into MyVow's own voice. A
 * doctrinal claim stated as MyVow's and traceable to nobody misrepresents what
 * a library teaches, and that library has a real complaint about it. Quoting a
 * named document by a named author is also simply more useful to a member:
 * "your pastor said this, in this sermon" is worth more than an anonymous
 * paraphrase.
 *
 * And this material is teaching, not clinical guidance. The clinical and
 * pastoral lanes are kept apart everywhere else in this codebase;
 * scripture-derived content arriving as therapeutic advice would quietly undo
 * that separation at the one point a member is most vulnerable. That sentence
 * does not vary by owner: it is the one line here that is a safety property
 * rather than a description.
 *
 * The passages arrive already screened for scripture (searchSermons). The
 * instruction about keeping the author's words apart from a reference exists
 * because the verifier judges any quotation beside a citation as that verse,
 * and a correctly attributed quotation should not be lost to that.
 *
 * Sources are grouped rather than listed flat, and the block says what was
 * compared and what was not. Both belong here rather than in a UI, because
 * this is the text the model reads before it decides whether to report a
 * disagreement or quietly resolve one.
 *
 * What DOES vary is what the collection is called. A congregation's preaching,
 * a seminary's library and a person's own reading are three different things,
 * and calling all of them "your church's preaching" tells two of those three
 * members something untrue about their own life.
 */
import type { SermonHit } from '@/lib/sermons/search'
import type { KnowledgeOwnerKind } from '@/lib/knowledge/owner'
import { comparisonScope, groupBySource, sourcesBlock } from '@/lib/knowledge/comparison'

/**
 * How one kind of library is described to its own member.
 *
 * `item` and `byline` carry together for the reason the rights terms carry
 * agreeing verbs together: "by document title and preacher" is the sentence
 * that results from picking one and forgetting the other.
 */
type LibraryVoice = {
  /** The collection, as the member would name it. */
  source: string
  /** One thing in it. */
  item: string
  /** Who produced it. */
  byline: string
  /** How the closing sentence names what they are reading. */
  belongs: string
}

/**
 * The neutral voice, used for an owner whose kind could not be read.
 *
 * Every word of it is true of a church, an institution and an individual
 * alike. That is the point: a lookup that fails must cost precision, never
 * accuracy.
 */
const NEUTRAL_VOICE: LibraryVoice = {
  source: "this member's OWN library",
  item: 'document',
  byline: 'author',
  belongs: 'teaching from their own library',
}

const VOICES: Record<KnowledgeOwnerKind, LibraryVoice> = {
  CHURCH: {
    source: "this member's OWN church's preaching",
    item: 'sermon',
    byline: 'preacher',
    belongs: 'pastoral teaching from their congregation',
  },
  INSTITUTION: {
    source: "this member's OWN institution's library",
    item: 'document',
    byline: 'author',
    belongs: "teaching from their institution's library",
  },
  INDIVIDUAL: NEUTRAL_VOICE,
}

/** How a library is described to its member. Exported for tests. */
export function libraryVoice(kind: KnowledgeOwnerKind | null): LibraryVoice {
  return kind ? VOICES[kind] : NEUTRAL_VOICE
}

/**
 * The grounding block, or null when there is nothing to ground on.
 *
 * `ownerKind` is required, not defaulted. A default would be one kind's
 * wording applied silently to the other two, and the compiler asking the
 * question at each new call site is the only thing that reliably gets it
 * asked. Pass null where the kind genuinely is not known.
 */
export function buildSermonGrounding(
  hits: SermonHit[],
  ownerKind: KnowledgeOwnerKind | null
): string | null {
  if (hits.length === 0) return null
  const v = libraryVoice(ownerKind)

  // Grouped by source, not listed flat. Two passages from one sermon are one
  // voice; a flat list invites the model to average several voices into a
  // position none of them holds.
  const groups = groupBySource(hits)
  const scope = comparisonScope(groups)

  return [
    `The following passages are from ${v.source}.`,
    '',
    sourcesBlock(groups),
    '',
    'How to use these:',
    '- Quote or cite a passage only when it genuinely speaks to what they asked.',
    '  If none of it is relevant, ignore all of it and answer normally. Never',
    '  force a citation to seem responsive.',
    `- Always attribute what you take, by ${v.item} title and ${v.byline}. Never`,
    '  present this teaching as your own words or as an unattributed claim.',
    `- Put the ${v.item} title and any of the ${v.byline}'s words you quote in a`,
    '  sentence of their own, with no Bible reference in it. A quotation that',
    '  shares a sentence with a Bible reference is checked as that verse and',
    '  removed if it is not the exact wording.',
    '- Where two sources above say different things, say so. Attribute each',
    '  position to its own source, with that source\'s own citations. Do not',
    '  choose between them, and do not blend them into a position neither',
    '  source holds.',
    `- ${scope.statement}`,
    `- This is ${v.belongs}. It is not clinical guidance, and it never replaces`,
    '  professional care where that is what they need.',
  ].join('\n')
}
