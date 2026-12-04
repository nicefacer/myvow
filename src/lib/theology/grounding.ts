/**
 * Turning a comparison brief into prompt context.
 *
 * The companion to buildSermonGrounding, and shaped by the same liability: a
 * doctrinal claim stated as MyVow's own and traceable to nobody misrepresents
 * what somebody teaches, and they have a real complaint about it. Everything
 * here is quoted and attributed.
 *
 * But this context carries a harder instruction than the sermon one, and it is
 * the reason the feature exists. The model is told NOT to resolve the
 * disagreement. A brief exists because a subject has more than one defensible
 * reading held by serious people; an assistant that reads the brief and then
 * announces the answer has destroyed exactly the thing the brief was built to
 * show. The instruction is stated three ways -- do not adjudicate, do not
 * imply a majority, do not let the ordering suggest a ranking -- because one
 * phrasing of a negative instruction is routinely optimised away.
 *
 * Scripture and interpretation are kept visually and structurally apart, with
 * verse text given once from the corpus and every reading attributed to the
 * person who holds it. That separation is the pedagogy: a young preacher
 * reading this context should be able to see which sentences are the text and
 * which are somebody's argument about the text.
 */
import { describeKind } from '@/lib/theology/evidence'
import type { BriefPosition, ComparisonBrief } from '@/lib/theology/types'

/** Keeps one position's block from crowding the rest of the prompt out. */
const MAX_EVIDENCE_PER_POSITION = 6
const MAX_HOLDERS_PER_POSITION = 5
const MAX_PASSAGES = 6

function holderLine(position: BriefPosition): string {
  if (position.holders.length === 0) {
    return '  Held by: no source in this reader\'s scope names anybody holding it.'
  }
  const shown = position.holders.slice(0, MAX_HOLDERS_PER_POSITION).map((h) => {
    const org = h.organisation?.name ? `, ${h.organisation.name}` : ''
    const tradition = h.organisation?.traditionName ? ` (${h.organisation.traditionName})` : ''
    const stance = h.stanceNote ? ` -- ${h.stanceNote}` : ''
    return `${h.name}${h.role ? `, ${h.role}` : ''}${org}${tradition}${stance}`
  })
  const more =
    position.holders.length > MAX_HOLDERS_PER_POSITION
      ? ` (and ${position.holders.length - MAX_HOLDERS_PER_POSITION} more)`
      : ''
  return `  Held by: ${shown.join('; ')}${more}`
}

function evidenceLines(position: BriefPosition): string[] {
  const lines: string[] = []
  for (const evidence of position.evidence.slice(0, MAX_EVIDENCE_PER_POSITION)) {
    const refs = evidence.verses.map((v) => v.citation).join(', ')
    if (evidence.kind === 'SCRIPTURE') {
      // Verse text is given once, in the scripture block above, and referenced
      // here. Repeating it per position would multiply the one thing in this
      // prompt that must be word-perfect.
      lines.push(`  - Scripture cited: ${refs || '(none resolved)'}`)
      continue
    }
    const where = refs ? ` on ${refs}` : ''
    lines.push(`  - ${describeKind(evidence.kind)}${where}: "${evidence.argument}"`)
  }
  if (position.evidence.length > MAX_EVIDENCE_PER_POSITION) {
    lines.push(`  - (${position.evidence.length - MAX_EVIDENCE_PER_POSITION} further arguments not shown)`)
  }
  return lines
}

export function buildComparisonGrounding(brief: ComparisonBrief): string | null {
  const hasContent =
    brief.positions.length > 0 || brief.scripture.length > 0 || brief.passages.length > 0
  if (!hasContent) return null

  const out: string[] = []

  out.push(
    'The following is a RESEARCH BRIEF on the subject asked about. It sets out',
    'more than one position held by serious people. It is not an answer, and it',
    'is not a ranking.'
  )
  if (brief.provenance.question) {
    out.push('', `Question: ${brief.provenance.question.title}`)
  }

  if (brief.scripture.length > 0) {
    out.push('', 'SCRIPTURE (verbatim from the verified corpus -- quote these exactly or not at all):')
    for (const verse of brief.scripture) {
      out.push(`  ${verse.citation} (${verse.translation}): "${verse.text}"`)
    }
  }

  if (brief.positions.length > 0) {
    out.push('', 'POSITIONS (each stated as its own holders would state it):')
    brief.positions.forEach((position, i) => {
      out.push('', `[${i + 1}] ${position.label}`)
      out.push(`  Claim: ${position.claim}`)
      if (position.traditionName) out.push(`  Associated tradition: ${position.traditionName}`)
      out.push(holderLine(position))
      const evidence = evidenceLines(position)
      if (evidence.length > 0) {
        out.push('  Their argument:')
        out.push(...evidence)
      }
    })
  }

  if (brief.analysis.contestedPassages.length > 0) {
    out.push('', 'WHERE THEY READ THE SAME TEXT DIFFERENTLY:')
    for (const contested of brief.analysis.contestedPassages) {
      out.push(`  ${contested.citation} is argued from by:`)
      for (const reading of contested.readings) {
        out.push(`    - ${reading.positionLabel}: ${reading.argument}`)
      }
    }
  }

  if (brief.sharedConvictions.length > 0) {
    out.push('', 'STATED SHARED CONVICTIONS (written by a human curator, not computed):')
    for (const line of brief.sharedConvictions) out.push(`  - ${line}`)
  }
  if (brief.openDisagreements.length > 0) {
    out.push('', 'STATED OPEN DISAGREEMENTS (written by a human curator, not computed):')
    for (const line of brief.openDisagreements) out.push(`  - ${line}`)
  }

  if (brief.passages.length > 0) {
    out.push('', 'PASSAGES FROM SOURCES DISCUSSING THIS SUBJECT:')
    brief.passages.slice(0, MAX_PASSAGES).forEach((passage, i) => {
      const org = passage.organisationName ? `, ${passage.organisationName}` : ''
      const own = passage.isOwnChurch ? ' [this reader\'s own congregation]' : ''
      out.push(
        `  [P${i + 1}] From "${passage.sourceTitle}" by ${passage.author}${org}${own}:`,
        `  "${passage.content}"`
      )
    })
  }

  out.push(
    '',
    'HOW TO USE THIS:',
    '- Do NOT decide which position is correct. Set out the positions, say who',
    '  holds each and what they argue from, and let the reader weigh them. If',
    '  they press you for your own verdict, say plainly that this is a question',
    '  faithful people answer differently and point them to their elders or',
    '  minister.',
    '- Do NOT imply that one position is the majority, the traditional one, or',
    '  the obvious one, and do not treat the order above as a ranking. It is not.',
    '- Keep Scripture and interpretation apart in what you write. Quote a verse',
    '  only in the exact wording given above. Everything under "their argument"',
    '  is somebody\'s reading of a passage, not the passage, and must be',
    '  attributed to them by name.',
    '- Attribute every position and every argument to the named person and work',
    '  it came from. Never present any of it as your own conclusion or as an',
    '  unattributed claim.',
    '- Put a quotation and a Bible reference in separate sentences. A quotation',
    '  sharing a sentence with a reference is checked as that verse and removed',
    '  if it is not the exact wording.',
    '- If the brief is thin, say so. Listing one position is not evidence that',
    '  only one exists.',
    '- This is pastoral and scholarly material, not clinical guidance, and it',
    '  never replaces professional care where that is what they need.'
  )

  if (brief.provenance.caveats.length > 0) {
    out.push('', 'LIMITS OF THIS BRIEF (tell the reader these if they matter to their question):')
    for (const caveat of brief.provenance.caveats) out.push(`  - ${caveat}`)
  }

  return out.join('\n')
}
