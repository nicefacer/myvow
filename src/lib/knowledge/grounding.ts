/**
 * Turns retrieved library passages into prompt context.
 *
 * A sibling of src/lib/sermons/grounding.ts, and deliberately NOT the same
 * wording, because the two make different claims about provenance. The sermon
 * block can say "this member's OWN church's preaching", which is both true and
 * the reason the member cares. This block cannot: the material came from
 * another congregation, a university library or somebody's family archive,
 * within the member's fellowship. Saying "your church" of it would be false,
 * and saying nothing would let the model imply it.
 *
 * The credit line is the grant's stored attributionText, passed through
 * verbatim. The model is told to use exactly that wording, because that is the
 * wording the contributor agreed to and the wording their attribution report
 * will show them. A model that paraphrased the credit would make the
 * contributor's own report disagree with what a reader saw.
 *
 * The passages arrive already screened for scripture (searchKnowledge), so any
 * sentence carrying a verse the WEB corpus cannot vouch for has been cut
 * before this function sees it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { KnowledgeHit } from '@/lib/knowledge/search'

/**
 * How many library passages may reach one prompt.
 *
 * Lower than the retrieval limit on purpose. The member's own church's sermons
 * are the more relevant material and are grounded separately; the library is
 * additive, and a prompt where it crowded out the congregation's own preaching
 * would be worse for the member even though it retrieved more.
 */
export const MAX_GROUNDED_PASSAGES = 4

export function buildKnowledgeGrounding(
  hits: KnowledgeHit[],
  opts: { libraryName?: string } = {}
): string | null {
  const shown = hits.slice(0, MAX_GROUNDED_PASSAGES)
  if (shown.length === 0) return null

  const library = opts.libraryName ? `the ${opts.libraryName} library` : 'a fellowship library'

  const passages = shown
    .map((h, i) => {
      // Title and credit on their own lines, so neither can be read as part of
      // the passage the verifier screens.
      return [
        `[L${i + 1}] "${h.title}"`,
        `Credit exactly as: ${h.attributedAs}`,
        `"${h.content}"`,
      ].join('\n')
    })
    .join('\n\n')

  return [
    `The following passages come from ${library} on MyVow: material that`,
    'congregations, schools, libraries and preachers in this fellowship',
    "contributed, with permission. They are NOT from this member's own",
    'congregation, and must never be described as their church, their pastor',
    'or their congregation.',
    '',
    passages,
    '',
    'How to use these:',
    '- Quote or cite a passage only when it genuinely speaks to what they',
    '  asked. If none of it is relevant, ignore all of it and answer normally.',
    '  Never force a citation to seem responsive.',
    '- When you take anything from a passage, credit it using exactly the',
    '  "Credit exactly as" line given for it, word for word. Do not shorten,',
    '  paraphrase or re-order it: that wording is what the contributor agreed',
    '  to and what they are shown that we displayed.',
    '- Never present this teaching as your own words, as an unattributed',
    "  claim, or as this member's own church's position.",
    '- Put the title and any quoted words in a sentence of their own, with no',
    '  Bible reference in it. A quotation sharing a sentence with a Bible',
    '  reference is checked as that verse and removed if the wording differs.',
    '- This is pastoral teaching from the wider fellowship. It is not clinical',
    '  guidance, and it never replaces professional care where that is what',
    '  they need.',
  ].join('\n')
}
