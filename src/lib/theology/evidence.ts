/**
 * Scripture, and claims about Scripture.
 *
 * Requirement 6 of the brief -- "distinguish direct Scripture from
 * interpretation" -- and the reason this feature is worth building rather than
 * retrieving one sermon and calling it the answer. A verse and a reading of
 * that verse are not the same kind of claim, and a research tool that lists
 * them together teaches a young preacher the exact habit it should be
 * breaking.
 *
 * Two rules, both enforced here rather than trusted to a template:
 *
 * A SCRIPTURE row never carries wording anybody typed. Its text is fetched
 * from scripture_verses at read time and the stored `argument` is ignored, so
 * a curator who mis-remembers a verse cannot put their version in front of a
 * reader. This is the same discipline the chat guardrail applies to model
 * output (src/lib/scripture/verify.ts), applied to curated content, because
 * curation is not proofreading.
 *
 * An unresolved citation is reported, not dropped. A reference the corpus
 * cannot vouch for means something is wrong with the curation, and hiding it
 * means nobody fixes it. It is listed as unresolved and shown as unresolved.
 *
 * Pure except for the verse lookup, which is injected. The classification
 * rules are therefore exhaustively testable without a database.
 */
import { formatCitation, normaliseCitation } from '@/lib/scripture/citations'
import type { BriefEvidence, BriefVerse, EvidenceKind } from '@/lib/theology/types'

/** The evidence kinds that are claims ABOUT scripture rather than scripture. */
export const INTERPRETIVE_KINDS: readonly EvidenceKind[] = [
  'INTERPRETATION',
  'INFERENCE',
  'LEXICAL',
  'TRADITION',
]

export function isScripture(kind: EvidenceKind): boolean {
  return kind === 'SCRIPTURE'
}

export function isInterpretation(kind: EvidenceKind): boolean {
  return !isScripture(kind)
}

/**
 * A human label for a kind, used in the brief and in the prompt context.
 *
 * Worded so the distinction survives being read quickly. "Interpretation" on
 * its own gets skimmed past; "a reading of the passage" does not.
 */
export function describeKind(kind: EvidenceKind): string {
  switch (kind) {
    case 'SCRIPTURE':
      return 'Scripture (verified against the corpus)'
    case 'INTERPRETATION':
      return 'Interpretation -- a reading of the passage'
    case 'INFERENCE':
      return 'Inference -- a conclusion drawn from several passages'
    case 'LEXICAL':
      return 'Lexical argument -- a claim about the original language'
    case 'TRADITION':
      return 'Appeal to tradition or historic practice'
  }
}

/** Looks verses up. The seam the tests replace. */
export type VerseResolver = (citations: string[]) => Promise<Map<string, BriefVerse>>

/**
 * Canonicalises the citations on an evidence row.
 *
 * Runs every stored string through the same resolver the scripture guardrail
 * uses, so "1Co 13:4", "First Corinthians 13:4" and "1 Corinthians 13:4" are
 * one citation rather than three. Without this the contested-passage analysis
 * would miss an overlap whenever two curators spelled a reference differently,
 * which is the most likely way for it to be quietly wrong.
 *
 * A string that resolves to no book is kept as written and reported
 * unresolved: a curator's "Genesys 1:1" is a mistake to surface, not a
 * citation to normalise into something it never said.
 */
export function canonicaliseCitations(raw: string[]): {
  canonical: string[]
  unparseable: string[]
} {
  const canonical: string[] = []
  const unparseable: string[] = []

  for (const entry of raw) {
    const trimmed = entry.trim()
    if (!trimmed) continue
    const parsed = normaliseCitation(trimmed)
    if (!parsed) {
      if (!unparseable.includes(trimmed)) unparseable.push(trimmed)
      continue
    }
    const formatted = formatCitation(parsed)
    if (!canonical.includes(formatted)) canonical.push(formatted)
  }

  return { canonical, unparseable }
}

/** One stored evidence row, before the corpus has been consulted. */
export interface StoredEvidence {
  id: string
  kind: EvidenceKind
  citations: string[]
  argument: string
  holderId: string | null
}

/**
 * Turns stored evidence into brief evidence, with the corpus consulted once.
 *
 * Batched deliberately: a brief with six positions and five arguments each
 * would otherwise make thirty round trips for verses that largely repeat.
 *
 * A SCRIPTURE row whose citations ALL fail to resolve has nothing left to
 * show -- its content was the verse, and the verse does not exist in the
 * corpus -- so it is dropped and its citations are surfaced on the rows that
 * remain. Any other kind keeps its argument: somebody's reasoning is still
 * their reasoning when one of its references is mistyped, and cutting it would
 * remove a real position from the comparison over a typo.
 */
export async function resolveEvidence(
  rows: StoredEvidence[],
  resolve: VerseResolver
): Promise<BriefEvidence[]> {
  const perRow = rows.map((row) => ({ row, ...canonicaliseCitations(row.citations) }))

  const wanted = Array.from(new Set(perRow.flatMap((r) => r.canonical)))
  const verses = wanted.length > 0 ? await resolve(wanted) : new Map<string, BriefVerse>()

  const out: BriefEvidence[] = []
  for (const { row, canonical, unparseable } of perRow) {
    const found: BriefVerse[] = []
    const missing: string[] = [...unparseable]

    for (const citation of canonical) {
      const verse = verses.get(citation)
      if (verse) found.push(verse)
      else missing.push(citation)
    }

    if (isScripture(row.kind) && found.length === 0) {
      // Nothing verified to show. Dropping it is the fail-closed choice: the
      // alternative is presenting a curator's remembered wording as the text
      // of Scripture.
      continue
    }

    out.push({
      id: row.id,
      kind: row.kind,
      // A SCRIPTURE row's content IS the verse text, which is already in
      // `verses`. Blanking the stored argument is what makes it impossible for
      // a retyped verse to reach a reader.
      argument: isScripture(row.kind) ? '' : row.argument,
      verses: found,
      unresolvedCitations: missing,
      holderId: row.holderId,
    })
  }

  return out
}

/**
 * How much of a position's case is Scripture and how much is reasoning.
 *
 * Shown in the brief because the ratio is itself informative: a position whose
 * case is six inferences and one verse is making a different kind of argument
 * from one resting on eight passages, and a reader deserves to see that
 * without counting by hand.
 */
export function countByKind(evidence: BriefEvidence[]): Record<EvidenceKind, number> {
  const counts: Record<EvidenceKind, number> = {
    SCRIPTURE: 0,
    INTERPRETATION: 0,
    INFERENCE: 0,
    LEXICAL: 0,
    TRADITION: 0,
  }
  for (const e of evidence) counts[e.kind] += 1
  return counts
}
