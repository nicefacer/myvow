/**
 * Rendering SIE's findings as a prompt block any model can read.
 *
 * This is the only place in the engine that knows about prompts at all,
 * and even here it knows nothing about a provider: it returns a string.
 * Whoever calls it decides where that string goes -- a system prompt, a
 * tool result, a retrieved document, another vendor's API entirely.
 *
 * The block is fenced, and the fence markers are stripped from any content
 * placed inside it. Record text is authored and reviewed, so this is
 * hardening rather than a live hole, but an unfenced interpolation into a
 * system prompt is a shape worth not having -- the same reasoning as
 * wrapScriptureContext and doctrinalGuidanceBlock.
 *
 * Pure: no database, no network, no clock.
 */
import type {
  CounsellingMode,
  Disagreement,
  PassageRecord,
  ResolvedPassage,
} from '@/lib/sie/types'

const OPEN = '[SIE APPROVED SCRIPTURE - BEGIN]'
const CLOSE = '[SIE APPROVED SCRIPTURE - END]'
const FENCE_PATTERN = /\[SIE APPROVED SCRIPTURE[^\]]*\]/gi

/** Strip anything that could be read as the fence itself. */
function fenced(value: string): string {
  return value.replace(FENCE_PATTERN, '').trim()
}

function bullets(items: string[], indent = '  '): string {
  return items.map((i) => `${indent}- ${fenced(i)}`).join('\n')
}

function renderPassage(passage: ResolvedPassage, mode: CounsellingMode): string {
  const r = passage.record
  const lines: string[] = []

  lines.push(`PASSAGE: ${r.citation}`)
  for (const verse of passage.verses) {
    // The exact text, as the corpus holds it. This is the only wording the
    // model may quote, and the verifier will cut anything else.
    lines.push(`  TEXT ${verse.citation}: "${verse.text}"`)
  }
  lines.push(`  PRINCIPLE: ${fenced(r.application.principle)}`)
  lines.push(`  HISTORICAL CONTEXT: ${fenced(r.context.historical)}`)
  lines.push(`  LITERARY CONTEXT: ${fenced(r.context.literary)}`)
  lines.push(`  IMMEDIATE CONTEXT: ${fenced(r.context.immediate)}`)

  for (const note of r.context.originalLanguage ?? []) {
    lines.push(
      `  ${note.language.toUpperCase()}: ${fenced(note.term)} -- ${fenced(note.gloss)}. ${fenced(note.significance)}`
    )
  }

  lines.push(`  COUNSELLING RELEVANCE: ${fenced(r.application.relevance)}`)
  lines.push('  HOW IT IS USED:')
  lines.push(bullets(r.application.interventions, '    '))

  // Clinical parallels are withheld in BIBLICAL mode, where the member has
  // asked for scripture-grounded guidance and clinical framing would be an
  // answer to a question they did not ask. The contraindications below are
  // never withheld in any mode.
  if (mode !== 'BIBLICAL' && r.application.clinicalParallels.length > 0) {
    lines.push('  CLINICAL PARALLELS:')
    lines.push(bullets(r.application.clinicalParallels, '    '))
  }

  lines.push('  DO NOT APPLY THIS PASSAGE WHEN:')
  lines.push(bullets(r.contraindications.doNotApplyWhen, '    '))
  lines.push(`  IF ONE OF THOSE HOLDS, SAY INSTEAD: ${fenced(r.contraindications.insteadSay)}`)

  if (r.crossReferences.length > 0) {
    lines.push(`  RELATED PASSAGES IN THIS BLOCK OR KNOWN TO THE ENGINE: ${r.crossReferences.join(', ')}`)
  }

  lines.push(
    `  SOURCE: ${fenced(r.attribution.authoredBy)}, reviewed ${r.attribution.reviewedAt}.`
  )

  return lines.join('\n')
}

function renderDisagreement(d: Disagreement): string {
  const lines: string[] = []
  lines.push(`CONTESTED: ${fenced(d.question)}`)
  for (const p of d.positions) {
    lines.push(`  POSITION: ${fenced(p.label)} -- ${fenced(p.summary)}`)
    lines.push(`    BASIS: ${fenced(p.basis)}`)
    lines.push(`    HELD BY: ${p.heldBy.map(fenced).join('; ')}`)
  }
  lines.push(`  REQUIRED HANDLING: ${fenced(d.handling)}`)
  return lines.join('\n')
}

export interface ContextBlockInput {
  passages: ResolvedPassage[]
  disagreements: Disagreement[]
  mode: CounsellingMode
  allowlist: string[]
  safetyNotes: string[]
  requiresSafetyResources: boolean
}

/**
 * The whole block.
 *
 * When nothing was retrieved this returns a block that says so explicitly
 * rather than an empty string. A model given no scripture block and no
 * explanation tends to supply scripture from memory; a model told plainly
 * that the engine found nothing citable does not. That sentence is the
 * guardrail doing its work in the prompt, before the verifier has to do it
 * in the output.
 */
export function buildContextBlock(input: ContextBlockInput): string {
  const parts: string[] = [OPEN]

  parts.push(
    'This block is the ONLY scripture you may quote this turn. Quote it exactly as written',
    'here. Do not quote any verse from memory, do not paraphrase a verse as though quoting it,',
    'and do not cite a reference that does not appear in the permitted list below. If the block',
    'does not address what the member needs, answer pastorally without citing scripture.',
    ''
  )

  if (input.passages.length === 0) {
    parts.push(
      'NO PASSAGE WAS RETRIEVED FOR THIS TURN.',
      'The engine found nothing in its knowledge base that genuinely addresses this message.',
      'That is a normal outcome, not an error. Answer without citing scripture. Do not supply a',
      'verse from your own memory to fill the gap.',
      ''
    )
  } else {
    for (const passage of input.passages) {
      parts.push(renderPassage(passage, input.mode), '')
    }
  }

  if (input.disagreements.length > 0) {
    parts.push(
      'CONTESTED INTERPRETATION. One or more passages above are read differently by',
      'Christians in good faith. You must not settle the question. Name the disagreement, give',
      'the positions without ranking them, and point the member to their own pastor or elders.',
      ''
    )
    for (const d of input.disagreements) {
      parts.push(renderDisagreement(d), '')
    }
  }

  if (input.safetyNotes.length > 0) {
    parts.push('SAFETY LIMITS IN FORCE FOR THIS TURN:', bullets(input.safetyNotes), '')
  }

  if (input.requiresSafetyResources) {
    parts.push(
      'This turn touches a passage with safety consequences. If anything in the member s',
      'message suggests they are being hurt, frightened or coerced, include support options',
      'plainly: 988 (Suicide and Crisis Lifeline) and 1-800-799-7233 (National Domestic',
      'Violence Hotline).',
      ''
    )
  }

  parts.push(
    'PERMITTED CITATIONS THIS TURN:',
    input.allowlist.length > 0
      ? input.allowlist.map((c) => `  - ${c}`).join('\n')
      : '  (none -- cite no scripture at all this turn)',
    CLOSE
  )

  return parts.join('\n')
}

/** The permitted-citation list for a set of records. Canonical form. */
export function allowlistFor(records: PassageRecord[]): string[] {
  return Array.from(new Set(records.map((r) => r.citation))).sort()
}
