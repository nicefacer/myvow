/**
 * Scripture in AI-drafted course text, checked against the corpus.
 *
 * Reuses the sermon scanner (src/lib/scripture/sermon-scan.ts), which already
 * judges text written by someone else exactly the way MyVow judges its own
 * answers: a reference to a verse that does not exist, a citation naming no
 * known book, or words presented as a verse that are not its WEB text.
 *
 * Fails closed: if the corpus cannot be read, every citation in the text is
 * reported as unverified rather than waved through.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { parseCitations, scanCitations } from '@/lib/scripture/citations'
import { lookupVerses } from '@/lib/scripture/corpus'
import { scanSermonText } from '@/lib/scripture/sermon-scan'
import type { ReviewIssue } from './ai-schemas'

export async function scriptureIssues(text: string): Promise<ReviewIssue[]> {
  if (!text.trim() || scanCitations(text).length === 0) return []
  let verses: Map<string, string>
  try {
    verses = await lookupVerses(parseCitations(text))
  } catch {
    return [
      {
        category: 'SCRIPTURE',
        severity: 'HIGH',
        problem: 'The scripture references in this text could not be checked against the Bible text right now. Check them by hand or run the review again.',
      },
    ]
  }
  return scanSermonText(text, verses).map((f) => ({
    category: 'SCRIPTURE' as const,
    severity: 'HIGH' as const,
    excerpt: f.excerpt,
    problem:
      f.kind === 'NONEXISTENT_REFERENCE'
        ? `${f.citation} does not exist in the Bible text MyVow uses.`
        : f.kind === 'UNRESOLVED_CITATION'
          ? `"${f.citation}" looks like a scripture reference but names no book of the Bible.`
          : `These words are presented as ${f.citation} but do not match its wording.`,
    suggestion: 'Correct the reference, or remove the quotation and refer to the passage in your own words.',
  }))
}
