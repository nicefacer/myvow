/**
 * The MyVow Scripture Intelligence Engine (SIE) -- shared vocabulary.
 *
 * SIE exists so that biblical competence is a property of MyVow, not of
 * whichever model happens to be generating this month. Nothing in this
 * directory may import a model SDK, a provider client, a prompt template
 * belonging to one model, or anything under src/lib/ai. The engine answers
 * questions about scripture; it does not know who is asking.
 *
 * That constraint is enforced by a test (sie-module-boundary.test.ts), not
 * just by intention, because the boundary is the whole point: swapping Qwen
 * for anything else must touch no file in here.
 *
 * Plain ASCII only, per repository convention. Greek and Hebrew appear
 * transliterated.
 */

/**
 * The counselling categories SIE classifies a member's situation into.
 *
 * Deliberately a closed set. A free-text topic string would drift across
 * callers until two parts of the product disagreed about what "conflict"
 * covers, and the retrieval ranking could no longer be reasoned about.
 */
export type TopicId =
  | 'marriage'
  | 'love'
  | 'communication'
  | 'conflict'
  | 'forgiveness'
  | 'infidelity'
  | 'intimacy'
  | 'parenting'
  | 'family'
  | 'emotional_wellbeing'
  | 'financial'
  | 'separation'
  | 'spiritual_growth'

/**
 * The three counselling postures a caller may ask for.
 *
 * These are modes of *application*, not of retrieval: SIE verifies scripture
 * identically in all three. What changes is how much scripture is placed in
 * front of the model and what it is told to do with it.
 */
export type CounsellingMode = 'CLINICAL' | 'BIBLICAL' | 'INTEGRATED'

/** A machine-checkable reference into the seeded verse corpus. */
export interface PassageRef {
  book: string
  chapter: number
  /** First verse of the passage. */
  verse: number
  /** Last verse, inclusive. Equal to `verse` for a single-verse passage. */
  endVerse?: number
}

/**
 * How confident SIE is that a topic applies.
 *
 * Scores are ordinal and comparable only within one classification call.
 * They are not probabilities and must never be shown to a member as one.
 */
export interface TopicMatch {
  topic: TopicId
  score: number
  /** The lexicon terms that fired, kept so a ranking can be explained. */
  matched: string[]
}

/**
 * A position Christians hold on a contested passage.
 *
 * `basis` is the textual or historical ground for the reading, not a slogan.
 * A position with no stated basis is not a position, it is a label, and
 * validation rejects it.
 */
export interface InterpretivePosition {
  label: string
  summary: string
  basis: string
  /** Traditions that commonly hold it. Illustrative, never exhaustive. */
  heldBy: string[]
}

/**
 * A passage Christians read differently.
 *
 * SIE never adjudicates. It reports that the disagreement exists, supplies
 * the positions, and requires the answer to name the disagreement and point
 * the member to their own pastor or elders. A church doctrinal profile may
 * add its tradition's reading as clearly-labelled additional context; it can
 * never suppress the other positions or remove the referral. That asymmetry
 * is the design, and it is tested.
 */
export interface Disagreement {
  /** Stable id, e.g. 'divorce-grounds'. */
  id: string
  question: string
  positions: InterpretivePosition[]
  /** What the model must do. Rendered verbatim into the context block. */
  handling: string
}

/**
 * Where a record's claims come from.
 *
 * Attribution is per record rather than per module so a record sourced from
 * a licensed commentary can sit beside a public-domain one without anyone
 * having to remember which is which.
 */
export interface Attribution {
  /** Verse text source. Always the corpus translation in practice. */
  textSource: string
  /** Who wrote the interpretive and counselling fields. */
  authoredBy: string
  /** Works consulted. Public-domain or openly licensed only. */
  consulted: string[]
  reviewedAt: string
}

/**
 * Safety limits on applying a passage.
 *
 * The single most important field in the record. Scripture misapplied to
 * someone in danger does not merely fail to help, it supplies the words
 * their abuser will use next. Every record that touches submission,
 * forgiveness, reconciliation, covenant permanence or suffering MUST carry
 * contraindications; validation enforces it rather than trusting an author
 * to remember.
 */
export interface Contraindications {
  /** Situations where this passage must not be offered as direction. */
  doNotApplyWhen: string[]
  /** What the answer must say instead when one of those holds. */
  insteadSay: string
  /** True when a safety-resource block must accompany any use. */
  requiresSafetyResources: boolean
}

/** How a passage is actually used with a member in distress. */
export interface CounsellingApplication {
  /** The pastoral point, in one sentence. */
  principle: string
  /** Why this helps, in counselling terms rather than devotional ones. */
  relevance: string
  /** Concrete things a counsellor might do with it. */
  interventions: string[]
  /** Evidence-based parallels, for INTEGRATED mode. Plain clinical language. */
  clinicalParallels: string[]
}

/** Context that keeps a verse from being read as a free-floating slogan. */
export interface PassageContext {
  /** Who wrote it, to whom, when, and what was going on. */
  historical: string
  /** What the passage is doing where it sits: genre, argument, flow. */
  literary: string
  /** The surrounding verses a reader needs. Prose, not a citation list. */
  immediate: string
  /**
   * Transliterated Greek or Hebrew, where a word genuinely carries weight
   * the English loses. Omitted rather than padded: a record that invents an
   * original-language insight to look thorough is worse than one without.
   */
  originalLanguage?: OriginalLanguageNote[]
}

export interface OriginalLanguageNote {
  /** Transliterated, per repository ASCII convention, e.g. 'orgizesthe'. */
  term: string
  language: 'Greek' | 'Hebrew' | 'Aramaic'
  gloss: string
  significance: string
}

/**
 * One passage, with everything needed to use it responsibly.
 *
 * The verse text is deliberately NOT stored here. It lives in the
 * scripture_verses table and is fetched at read time, so a knowledge record
 * can never drift from the corpus the guardrail checks against. A record
 * that carried its own copy of the text would eventually disagree with the
 * verifier, and the member would be shown a verse that failed its own check.
 */
export interface PassageRecord {
  /** Stable id, e.g. 'eph-4-26'. Used by cross-references. */
  id: string
  ref: PassageRef
  /** Canonical citation string, e.g. 'Ephesians 4:26'. Derived, not free text. */
  citation: string
  primaryTopic: TopicId
  topics: TopicId[]
  /** Retrieval terms beyond the topic lexicon. Lowercase. */
  keywords: string[]
  context: PassageContext
  application: CounsellingApplication
  contraindications: Contraindications
  /** Ids of other records. Validated to exist; dangling links fail the build. */
  crossReferences: string[]
  /** Ids of Disagreement entries this passage is caught up in. */
  disagreements: string[]
  attribution: Attribution
}

/** What a caller asks SIE for. */
export interface SieRequest {
  /** The member's own words, already past the safety perimeter. */
  text: string
  mode: CounsellingMode
  /**
   * The member's church tradition, when they belong to one with an active
   * doctrinal profile. Additive only -- see Disagreement.
   */
  tradition?: string | null
  /** Upper bound on passages returned. Defaults to 4. */
  limit?: number
  /** Corpus translation. Defaults to the corpus default. */
  translation?: string
}

/** A passage SIE selected, with its verified text attached. */
export interface ResolvedPassage {
  record: PassageRecord
  /** Verse text from the corpus, keyed by canonical citation. */
  verses: Array<{ citation: string; text: string }>
  /** Why this passage was chosen, for logging and for the admin view. */
  rationale: string
  score: number
}

/** Everything SIE has to say about one request. */
export interface SieResult {
  topics: TopicMatch[]
  passages: ResolvedPassage[]
  disagreements: Disagreement[]
  /** Union of contraindications across selected passages, de-duplicated. */
  safety: {
    active: boolean
    notes: string[]
    insteadSay: string[]
    requiresSafetyResources: boolean
  }
  /**
   * The exact citations this turn may use. Everything else is a violation.
   * Already filtered to what the corpus can vouch for.
   */
  allowlist: string[]
  /** The provider-agnostic context block to place in any model's prompt. */
  contextBlock: string
  /** Formatted citations for display, with attribution and licence. */
  citations: string[]
  /** True when retrieval ran but found nothing worth offering. */
  empty: boolean
}
