/**
 * Every curated passage must exist in the committed corpus.
 *
 * This is the check that catches the worst authoring mistake available: a
 * knowledge record built on a verse reference that is wrong. Nothing about
 * such a record looks broken -- it has context, an application, safety
 * limits -- and it would pass every other test in the suite. In production
 * the engine would place it in front of a model, the model would build an
 * answer around it, and the guardrail would then cut the citation out,
 * leaving a member with an answer whose scriptural basis has silently
 * vanished.
 *
 * Reads the committed corpus file directly, so it needs no database and
 * runs in CI. The seed path performs the same check against the live table.
 */
import { PASSAGE_RECORDS } from '@/lib/sie/records'
import { recordsMissingFromCorpus } from '@/lib/sie/validate'
import { resolveBook } from '@/lib/scripture/books'
import { quoteMatchesVerse } from '@/lib/scripture/quotes'
import { readCorpus } from '../scripts/seed-scripture'

/**
 * Canonical citation -> verse text, read with the seed script's own parser.
 *
 * Using readCorpus rather than a regex here is deliberate: it applies the
 * same omitted-verse rule the seeder does, so this test asks whether a
 * record's verse will actually be in scripture_verses, not merely whether a
 * line for it exists in the file. The WEB omits a handful of references
 * whose text is a textual variant; those are never seeded, so a record
 * built on one would find nothing at runtime.
 */
const { verses: PARSED, omitted: OMITTED } = readCorpus()
const CORPUS = new Map(
  PARSED.map((v) => [`${v.book} ${v.chapter}:${v.verse}`, v.text])
)

describe('SIE records against the committed corpus', () => {
  it('reads the corpus the way the seeder does', () => {
    // 31,103 references in the canon, a handful of which the WEB leaves
    // without text and the seeder therefore skips.
    expect(CORPUS.size + OMITTED).toBe(31103)
    expect(CORPUS.size).toBeGreaterThan(31000)
  })

  it('curates no passage the seeder would skip as omitted', () => {
    // A record built on an omitted reference parses, validates and then
    // finds no verse at runtime. Caught here rather than in production.
    const omittedRecords = PASSAGE_RECORDS.filter(
      (r) => !CORPUS.has(`${r.ref.book} ${r.ref.chapter}:${r.ref.verse}`)
    ).map((r) => r.citation)
    expect(omittedRecords).toEqual([])
  })

  it('holds the opening verse of every curated passage', () => {
    expect(recordsMissingFromCorpus(CORPUS.keys())).toEqual([])
  })

  it('holds every verse of every curated range', () => {
    // A record citing 4:26 but declaring endVerse 27 must have both, or the
    // engine offers half a passage and the model fills in the rest.
    const missing: string[] = []
    for (const record of PASSAGE_RECORDS) {
      const last = record.ref.endVerse ?? record.ref.verse
      for (let v = record.ref.verse; v <= last; v += 1) {
        const citation = `${record.ref.book} ${record.ref.chapter}:${v}`
        if (!CORPUS.has(citation)) missing.push(`${record.id} -> ${citation}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('uses the canonical book name the corpus resolves to', () => {
    // 'Psalm 51:10' parses, but the corpus key is 'Psalms 51:10'. A record
    // spelling it the first way would never find its own verse.
    //
    // PROTESTANT because that is the canon the seeder builds this corpus in
    // (scripts/seed-scripture.ts). resolveBook now requires the canon rather
    // than defaulting to one, so calling it without makes every lookup return
    // null -- which is what this assertion caught.
    for (const record of PASSAGE_RECORDS) {
      expect(resolveBook(record.ref.book, 'PROTESTANT')).toBe(record.ref.book)
    }
  })

  it('quotes nothing in its own prose that the corpus contradicts', () => {
    // Records are not supposed to carry verse text at all -- it comes from
    // the corpus at read time. This checks the rule held: if a record's
    // prose contains a long double-quoted passage that looks like scripture
    // for its own citation, it must match the corpus wording exactly.
    const offences: string[] = []
    for (const record of PASSAGE_RECORDS) {
      const corpusText = CORPUS.get(record.citation)
      if (!corpusText) continue
      const prose = JSON.stringify(record)
      for (const match of prose.matchAll(/\\"([^"\\]{40,})\\"/g)) {
        const quoted = match[1]
        // Only flag a quotation that is trying to be this verse: it shares
        // a distinctive opening run of words with the corpus text.
        const opening = corpusText.replace(/[^a-zA-Z ]/g, '').trim().split(/\s+/).slice(0, 4).join(' ')
        if (!opening || !quoted.toLowerCase().includes(opening.toLowerCase())) continue
        if (!quoteMatchesVerse(quoted, corpusText)) {
          offences.push(`${record.id}: ${quoted.slice(0, 60)}`)
        }
      }
    }
    expect(offences).toEqual([])
  })
})
