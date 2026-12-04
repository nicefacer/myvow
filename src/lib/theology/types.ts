/**
 * The shape of a comparison brief.
 *
 * One file so the engine, the API route, the UI and the prompt builder all
 * describe the same object. The seven things a brief must do are numbered here
 * against the fields that do them, because a field whose purpose is not
 * obvious gets dropped by the next person to touch this.
 *
 *   1. Retrieve relevant Bible passages        -> scripture
 *   2. Identify sermons discussing the subject -> passages, sources
 *   3. Identify different interpretations      -> positions
 *   4. Identify who holds them                 -> position.holders
 *   5. Present their biblical arguments        -> position.evidence
 *   6. Separate Scripture from interpretation  -> evidence.kind, and scripture
 *                                                 text served from the corpus
 *   7. Agreement and disagreement              -> analysis, sharedConvictions,
 *                                                 openDisagreements
 */
import type { VisibilityBand } from '@/lib/theology/visibility'

export type EvidenceKind = 'SCRIPTURE' | 'INTERPRETATION' | 'INFERENCE' | 'LEXICAL' | 'TRADITION'

export type SourceKind =
  | 'SERMON'
  | 'LECTURE'
  | 'DEBATE'
  | 'CLASS'
  | 'BOOK'
  | 'ARTICLE'
  | 'COMMENTARY'
  | 'PERIODICAL'
  | 'POSITION_PAPER'

/** A verse, as the corpus holds it. Never as anybody retyped it. */
export interface BriefVerse {
  citation: string
  text: string
  translation: string
  licenseNote: string
}

/** The institution behind a source, so a reader can weigh it. */
export interface BriefOrganisation {
  id: string
  name: string
  kind: string
  traditionName: string | null
  traditionFamily: string | null
}

/** A citable work in the brief. */
export interface BriefSource {
  id: string
  kind: SourceKind
  title: string
  author: string
  authorRole: string | null
  publishedOn: string | null
  sourceUrl: string | null
  licenseNote: string | null
  visibility: VisibilityBand
  organisation: BriefOrganisation | null
  /** True when this is one of the viewer's own congregations' works. */
  isOwnChurch: boolean
}

/**
 * One argument.
 *
 * `verses` carries corpus text for every citation that resolved;
 * `unresolvedCitations` carries the ones that did not. A reference the corpus
 * cannot vouch for is named as unresolved rather than silently dropped --
 * dropping it hides a mistake in the curation, and showing it as if verified
 * is the failure this engine exists to prevent.
 */
export interface BriefEvidence {
  id: string
  kind: EvidenceKind
  /** Empty for a SCRIPTURE row: its content is the verse text. */
  argument: string
  verses: BriefVerse[]
  unresolvedCitations: string[]
  /** Who makes this argument. Null means every holder of the position does. */
  holderId: string | null
}

/** A named person who holds a position, in a named work. */
export interface BriefHolder {
  id: string
  name: string
  role: string | null
  stanceNote: string | null
  excerpt: string | null
  excerptLocator: string | null
  sourceId: string
  organisation: BriefOrganisation | null
}

/** One interpretation, as its holders would state it. */
export interface BriefPosition {
  id: string
  slug: string
  label: string
  claim: string
  summary: string | null
  traditionName: string | null
  holders: BriefHolder[]
  evidence: BriefEvidence[]
  /** Every canonical citation any of this position's evidence rests on. */
  citations: string[]
}

/** A retrieved passage that discusses the subject, whoever holds what. */
export interface BriefPassage {
  sourceId: string
  sourceTitle: string
  author: string
  kind: SourceKind
  organisationName: string | null
  traditionName: string | null
  content: string
  locator: string | null
  similarity: number
  isOwnChurch: boolean
}

/**
 * What the engine computed about agreement and disagreement.
 *
 * Computed, and only ever the things that can honestly be computed. See
 * analysis.ts: citation overlap is reported as "both positions argue from this
 * passage", never as agreement, because two positions arguing from Matthew
 * 19:9 are usually disagreeing about Matthew 19:9.
 */
export interface BriefAnalysis {
  /** Passages more than one position argues from, with each reading. */
  contestedPassages: Array<{
    citation: string
    verse: BriefVerse | null
    readings: Array<{ positionId: string; positionLabel: string; kind: EvidenceKind; argument: string }>
  }>
  /** Passages only one position brings, by position. */
  distinctivePassages: Array<{
    positionId: string
    positionLabel: string
    citations: string[]
  }>
  /** How much of each position's case is scripture versus reasoning about it. */
  evidenceMix: Array<{
    positionId: string
    positionLabel: string
    counts: Record<EvidenceKind, number>
  }>
  /** Traditions represented among the holders, so a gap is visible. */
  traditionsRepresented: string[]
  /**
   * Positions with no named holder in a source the viewer can reach.
   *
   * Not a defect to hide. It is the honest statement that the brief lists a
   * view it cannot show the viewer anybody holding -- either because the work
   * is outside their scope or because nobody has curated one yet.
   */
  positionsWithoutReachableHolder: string[]
}

/** What the viewer asked and how far the brief could see. */
export interface BriefProvenance {
  question: { id: string; slug: string; title: string; summary: string | null } | null
  /** The free-text query, when the brief was assembled from one. */
  query: string | null
  bands: VisibilityBand[]
  ownMaterialOnly: boolean
  /** True when the corpus reachable at this scope held nothing to compare. */
  empty: boolean
  /**
   * Said plainly in the response rather than only in a design document: a
   * brief is the state of a curated corpus at this scope, not the state of
   * Christian thought.
   */
  caveats: string[]
}

export interface ComparisonBrief {
  provenance: BriefProvenance
  /** Requirement 1: the passages the question turns on, from the corpus. */
  scripture: BriefVerse[]
  /** Requirement 3-6. */
  positions: BriefPosition[]
  /** Requirement 2. */
  passages: BriefPassage[]
  sources: BriefSource[]
  /** Requirement 7, computed. */
  analysis: BriefAnalysis
  /** Requirement 7, editorial. Labelled as such wherever it is shown. */
  sharedConvictions: string[]
  openDisagreements: string[]
}
