/**
 * Where the positions actually meet, and where they part.
 *
 * Requirement 7 of the brief, and the place it would be easiest to be
 * dishonest. The tempting implementation computes "agreement" from citation
 * overlap: two positions both cite Matthew 19:9, call it common ground. That
 * inference is not merely weak, it is backwards. Two positions arguing from
 * Matthew 19:9 are, nearly always, disagreeing about Matthew 19:9. Overlap
 * locates the dispute; it does not resolve it.
 *
 * So this module computes only what can be computed, and labels it as what it
 * is:
 *
 *   contestedPassages     a verse more than one position argues from, with
 *                         each position's reading beside it. The single most
 *                         useful thing in the brief: here is the text, here is
 *                         what each side does with it.
 *   distinctivePassages   a verse only one position brings. Often the real
 *                         tell -- the passage the other positions have to
 *                         account for and do not mention.
 *   evidenceMix           how much of each case is Scripture and how much is
 *                         reasoning about it.
 *   traditionsRepresented which traditions are actually in the brief, so a
 *                         gap is visible rather than invisible.
 *   positionsWithoutReachableHolder
 *                         positions the brief lists but cannot show anybody
 *                         holding at this scope.
 *
 * Statements of shared conviction and open dispute are editorial: a curator
 * writes them on the question and signs them, and the brief shows them under
 * their own heading as editorial. That is the honest division of labour --
 * arithmetic for what is countable, a named human for what is a judgement.
 *
 * Pure. No database, no network, no clock.
 */
import { countByKind } from '@/lib/theology/evidence'
import type {
  BriefAnalysis,
  BriefPosition,
  BriefVerse,
  EvidenceKind,
} from '@/lib/theology/types'

/**
 * Every canonical citation a position's evidence rests on, de-duplicated.
 *
 * Reads the resolved verses rather than the raw citation strings, so a
 * reference the corpus could not vouch for never reaches the analysis. An
 * unresolved citation is a curation defect; counting it as a contested passage
 * would make two curators' typos look like a theological dispute.
 */
export function citationsOf(position: BriefPosition): string[] {
  const seen: string[] = []
  for (const evidence of position.evidence) {
    for (const verse of evidence.verses) {
      if (!seen.includes(verse.citation)) seen.push(verse.citation)
    }
  }
  return seen
}

/**
 * Orders citations canonically rather than alphabetically.
 *
 * "Matthew 19:9" before "Romans 7:2" before "1 Corinthians 7:15" is what a
 * reader expects from a list of references. Alphabetical ordering puts
 * 1 Corinthians first and reads as a bug.
 *
 * The order is taken from the positions themselves -- first appearance wins --
 * which keeps this module free of a canon table and keeps the output stable
 * for a given brief.
 */
function orderedCitations(positions: BriefPosition[]): string[] {
  const order: string[] = []
  for (const position of positions) {
    for (const citation of citationsOf(position)) {
      if (!order.includes(citation)) order.push(citation)
    }
  }
  return order
}

/** Verse text for a citation, from whichever evidence row carried it. */
function verseFor(positions: BriefPosition[], citation: string): BriefVerse | null {
  for (const position of positions) {
    for (const evidence of position.evidence) {
      const hit = evidence.verses.find((v) => v.citation === citation)
      if (hit) return hit
    }
  }
  return null
}

/**
 * What each position does with one passage.
 *
 * A SCRIPTURE-kind row has no argument of its own -- its content is the verse
 * -- so it contributes "cites it without comment", which is itself a finding:
 * a position that quotes a verse and never says what it takes from it is
 * making a weaker case than one that does.
 */
function readingsFor(
  positions: BriefPosition[],
  citation: string
): BriefAnalysis['contestedPassages'][number]['readings'] {
  const readings: BriefAnalysis['contestedPassages'][number]['readings'] = []

  for (const position of positions) {
    for (const evidence of position.evidence) {
      if (!evidence.verses.some((v) => v.citation === citation)) continue
      readings.push({
        positionId: position.id,
        positionLabel: position.label,
        kind: evidence.kind,
        argument: evidence.argument || 'Cites the passage without comment.',
      })
    }
  }

  return readings
}

/** How many distinct positions argue from a citation. */
function positionsCiting(positions: BriefPosition[], citation: string): string[] {
  return positions.filter((p) => citationsOf(p).includes(citation)).map((p) => p.id)
}

export function analysePositions(positions: BriefPosition[]): BriefAnalysis {
  const contestedPassages: BriefAnalysis['contestedPassages'] = []
  const distinctiveByPosition = new Map<string, string[]>()

  for (const citation of orderedCitations(positions)) {
    const citing = positionsCiting(positions, citation)

    if (citing.length > 1) {
      contestedPassages.push({
        citation,
        verse: verseFor(positions, citation),
        readings: readingsFor(positions, citation),
      })
      continue
    }

    const only = citing[0]
    if (!only) continue
    const list = distinctiveByPosition.get(only) ?? []
    list.push(citation)
    distinctiveByPosition.set(only, list)
  }

  const distinctivePassages: BriefAnalysis['distinctivePassages'] = positions
    .filter((p) => (distinctiveByPosition.get(p.id) ?? []).length > 0)
    .map((p) => ({
      positionId: p.id,
      positionLabel: p.label,
      citations: distinctiveByPosition.get(p.id) ?? [],
    }))

  const evidenceMix: BriefAnalysis['evidenceMix'] = positions.map((p) => ({
    positionId: p.id,
    positionLabel: p.label,
    counts: countByKind(p.evidence),
  }))

  const traditionsRepresented: string[] = []
  for (const position of positions) {
    for (const name of [
      position.traditionName,
      ...position.holders.map((h) => h.organisation?.traditionName ?? null),
    ]) {
      if (name && !traditionsRepresented.includes(name)) traditionsRepresented.push(name)
    }
  }

  const positionsWithoutReachableHolder = positions
    .filter((p) => p.holders.length === 0)
    .map((p) => p.label)

  return {
    contestedPassages,
    distinctivePassages,
    evidenceMix,
    traditionsRepresented,
    positionsWithoutReachableHolder,
  }
}

/**
 * The caveats a brief carries, derived from what it actually contains.
 *
 * Generated rather than hard-coded in the UI, so the API, the page and the
 * prompt context all state the same limits, and so a limit that stops applying
 * stops being stated. A brief that over-claims is worse than no brief: the
 * failure mode this feature exists to correct is a confident answer with one
 * source behind it.
 */
export function briefCaveats(input: {
  positions: BriefPosition[]
  analysis: BriefAnalysis
  ownMaterialOnly: boolean
  sourceCount: number
  hasEditorialSummary: boolean
}): string[] {
  const caveats: string[] = []

  caveats.push(
    'This brief is the state of a curated corpus, not the state of Christian thought. A position nobody has curated here is missing from it, not absent from the church.'
  )

  if (input.ownMaterialOnly) {
    caveats.push(
      'Your church has set its research scope to its own material, so nothing from another congregation or institution is included.'
    )
  }

  if (input.positions.length === 1) {
    caveats.push(
      'Only one position is curated for this question. Treat that as a gap in the corpus rather than as consensus.'
    )
  }

  if (input.positions.length === 0) {
    caveats.push('No positions are curated for this question at your scope.')
  }

  if (input.analysis.positionsWithoutReachableHolder.length > 0) {
    caveats.push(
      `No reachable source names anybody holding: ${input.analysis.positionsWithoutReachableHolder.join('; ')}. The position is listed; the attribution is not yet verifiable here.`
    )
  }

  if (input.analysis.contestedPassages.length === 0 && input.positions.length > 1) {
    caveats.push(
      'The curated positions argue from different passages and share none, so this brief cannot show you where they read the same text differently.'
    )
  }

  if (input.sourceCount === 1) {
    caveats.push('One source stands behind this brief. One source is not a survey.')
  }

  if (!input.hasEditorialSummary) {
    caveats.push(
      'Nobody has yet written a statement of what these positions share and where they genuinely divide. What is shown above is counted, not judged.'
    )
  }

  return caveats
}

/** For the UI: a short label for an evidence-mix row. */
export function describeMix(counts: Record<EvidenceKind, number>): string {
  const scripture = counts.SCRIPTURE
  const reasoning = counts.INTERPRETATION + counts.INFERENCE + counts.LEXICAL + counts.TRADITION
  const verses = scripture === 1 ? '1 passage' : `${scripture} passages`
  const args = reasoning === 1 ? '1 argument about them' : `${reasoning} arguments about them`
  return `${verses}, ${args}`
}
