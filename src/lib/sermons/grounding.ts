/**
 * Turns retrieved sermon passages into prompt context.
 *
 * Two rules shape the wording, and both are liability rather than style.
 *
 * Passages are quoted and attributed, never blended into MyVow's own voice. A
 * doctrinal claim stated as MyVow's and traceable to nobody misrepresents what
 * a church teaches, and that church has a real complaint about it. Quoting a
 * named sermon by a named preacher is also simply more useful to a member:
 * "your pastor said this, in this sermon" is worth more than an anonymous
 * paraphrase.
 *
 * And this material is pastoral teaching, not clinical guidance. The clinical
 * and pastoral lanes are kept apart everywhere else in this codebase;
 * scripture-derived content arriving as therapeutic advice would quietly undo
 * that separation at the one point a member is most vulnerable.
 *
 * The passages arrive already screened for scripture (searchSermons). The
 * instruction about keeping the preacher's words apart from a reference
 * exists because the verifier judges any quotation beside a citation as that
 * verse, and a correctly attributed quotation should not be lost to that.
 */
import type { SermonHit } from '@/lib/sermons/search'

/**
 * How one sermon is named wherever it is cited.
 *
 * This string is a citation handle, not a display nicety, and it has to be
 * identical in three places: the enum the model's `sermon_sources` field is
 * narrowed to, the attribution printed in the block below, and the set the
 * verifier checks a cited source against. Built here so those three cannot
 * drift -- a label the model is told to copy but the verifier does not
 * recognise would silently drop every source a turn cited.
 *
 * No quotation marks around the title: the label has to survive being
 * embedded in a JSON Schema enum and compared byte for byte, and a title in
 * quotes inside a quoted string is one escaping bug away from never matching.
 */
function sermonLabel(hit: SermonHit): string {
  return hit.preacher ? `${hit.sermonTitle} by ${hit.preacher}` : hit.sermonTitle
}

/**
 * The sermons this turn may cite, one entry each.
 *
 * Retrieval returns chunks, so a single sermon commonly arrives several times;
 * offering the model the same label twice invites it to cite it twice. Keyed
 * on sermonId rather than the label, so two sermons that happen to share a
 * title and preacher still collapse to the one citable name a reader could
 * act on.
 */
export function sermonSourceLabels(hits: SermonHit[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const hit of hits) {
    if (seen.has(hit.sermonId)) continue
    seen.add(hit.sermonId)
    out.push(sermonLabel(hit))
  }
  return out
}

export function buildSermonGrounding(hits: SermonHit[]): string | null {
  if (hits.length === 0) return null

  const passages = hits
    .map((h, i) => `[${i + 1}] From ${sermonLabel(h)}:\n"${h.content}"`)
    .join('\n\n')

  return [
    "The following passages are from this member's OWN church's preaching.",
    '',
    passages,
    '',
    'How to use these:',
    '- Quote or cite a passage only when it genuinely speaks to what they asked.',
    '  If none of it is relevant, ignore all of it and answer normally. Never',
    '  force a citation to seem responsive.',
    '- Always attribute what you take, by sermon title and preacher. Never',
    '  present this teaching as your own words or as an unattributed claim.',
    '- List every sermon you drew on in sermon_sources, copying the name after',
    '  "From" above exactly as it is written. Never list one you did not use,',
    '  and never write a sermon name that does not appear above.',
    "- Put the sermon title and any of the preacher's words you quote in a",
    '  sentence of their own, with no Bible reference in it. A quotation that',
    '  shares a sentence with a Bible reference is checked as that verse and',
    '  removed if it is not the exact wording.',
    '- This is pastoral teaching from their congregation. It is not clinical',
    '  guidance, and it never replaces professional care where that is what',
    '  they need.',
  ].join('\n')
}
