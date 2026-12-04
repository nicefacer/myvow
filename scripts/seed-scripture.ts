/**
 * Loads the verified verse corpus into ScriptureVerse.
 *
 * Reads the committed, gzipped file rather than fetching: the seed must be
 * deterministic and must work offline and in CI, which a network dependency on
 * a third-party host cannot promise. See prisma/data/scripture/SOURCE.md.
 *
 * Idempotent. Re-running replaces the translation's rows wholesale rather than
 * merging, so a corrected corpus cannot leave stale verses behind for the
 * guardrail to treat as authoritative.
 */
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { gunzipSync } from 'zlib'
import path from 'path'
import { PrismaClient } from '@prisma/client'
import { resolveBookCode } from '../src/lib/scripture/books'
import { normaliseCitation } from '../src/lib/scripture/citations'
import { curatedCitations } from '../src/lib/sie/records'
import { recordsMissingFromCorpus } from '../src/lib/sie/validate'

const TRANSLATION = 'WEB'
const LICENSE_NOTE =
  'World English Bible (WEB), 2020 stable text edition. Public Domain. ' +
  '"World English Bible" is a trademark of eBible.org; text is stored unaltered.'

const CORPUS = path.join(process.cwd(), 'prisma/data/scripture/web-protestant.txt.gz')

export interface ParsedVerse {
  book: string
  chapter: number
  verse: number
  text: string
}

/** One line of eBible verse-per-line format: `CODE C:V text`. */
export function parseVplLine(line: string): ParsedVerse | null {
  const m = /^([A-Z0-9]{3})\s+(\d+):(\d+)\s+(.+)$/.exec(line.trim())
  if (!m) return null
  // PROTESTANT explicitly: this parser reads web-protestant.txt.gz, whose
  // 66 books ARE the Protestant canon. Another edition needs its own canon
  // passed here, and passing the wrong one would seed a book under a canon
  // that does not receive it.
  const book = resolveBookCode(m[1], 'PROTESTANT')
  // A code outside this canon resolves to null. Skipping it here is how the
  // canon filter is enforced at seed time as well as in the committed file.
  if (!book) return null
  const chapter = Number(m[2])
  const verse = Number(m[3])
  if (chapter < 1 || verse < 1) return null
  return { book, chapter, verse, text: m[4].trim() }
}

/**
 * A reference carrying no text at all.
 *
 * WEB follows a critical text, and five verses present in the Textus Receptus
 * are absent from it -- Luke 17:36, Acts 8:37, Acts 15:34, Acts 24:7 and
 * Romans 16:25. WEB keeps the verse number as a placeholder with nothing after
 * it. These lines are well-formed, not corrupt.
 */
const OMITTED_RE = /^([A-Z0-9]{3})\s+(\d+):(\d+)\s*$/

export function isOmittedVerse(line: string): boolean {
  return OMITTED_RE.test(line.trim())
}

export function readCorpus(): { verses: ParsedVerse[]; omitted: number } {
  const lines = gunzipSync(readFileSync(CORPUS)).toString('utf8').split('\n')
  const verses: ParsedVerse[] = []
  let omitted = 0
  for (const line of lines) {
    if (!line.trim()) continue

    // Not seeded. There is no text to check a quotation against, so storing an
    // empty string would score every quote attributed to these references at
    // zero overlap and flag faithful ones as fabrications. Absent from the
    // corpus is the honest state: the wording check then declines to judge,
    // exactly as it does when the corpus is unavailable, while the allowlist
    // check still governs. Counted rather than silently dropped -- a corpus
    // that quietly loses rows is how a guardrail rots.
    if (isOmittedVerse(line)) {
      omitted++
      continue
    }

    const parsed = parseVplLine(line)
    // Fail loudly. A half-loaded corpus is worse than none: verification would
    // treat the gaps as "this verse does not exist" and reject real citations.
    if (!parsed) throw new Error(`Unparseable corpus line: ${line.slice(0, 80)}`)
    verses.push(parsed)
  }
  if (verses.length === 0) throw new Error('Corpus parsed to zero verses')
  return { verses, omitted }
}

async function main() {
  const prisma = new PrismaClient()
  try {
    const { verses, omitted } = readCorpus()
    console.log(`Parsed ${verses.length} verses (${omitted} textual-critical omissions skipped)`)

    // The edition must be registered, and the file must be the one the
    // registry recorded. Without this check the provenance is decoration: a
    // replaced corpus would seed happily under a checksum describing the text
    // it replaced, and every later claim that this edition was reviewed would
    // be about a file nobody reviewed.
    const edition = await prisma.scriptureTranslation.findUnique({
      where: { code: TRANSLATION },
      select: { corpusSha256: true, reviewStatus: true, isAvailable: true },
    })
    if (!edition) {
      throw new Error(
        `No scripture_translations row for ${TRANSLATION}. Register the edition before seeding it.`
      )
    }
    const fileSha = createHash('sha256').update(readFileSync(CORPUS)).digest('hex')
    if (edition.corpusSha256 && edition.corpusSha256 !== fileSha) {
      throw new Error(
        `Corpus file does not match the checksum recorded for ${TRANSLATION}.\n` +
          `  recorded: ${edition.corpusSha256}\n  file:     ${fileSha}\n` +
          'Re-register the edition through review rather than seeding an unreviewed text.'
      )
    }
    if (!edition.isAvailable) {
      console.warn(
        `Note: ${TRANSLATION} is registered but not available (${edition.reviewStatus}). ` +
          'Verses will be seeded and remain unquotable until it is approved.'
      )
    }

    await prisma.scriptureVerse.deleteMany({ where: { translation: TRANSLATION } })

    const rows = verses.map((v) => ({ ...v, translation: TRANSLATION, licenseNote: LICENSE_NOTE }))
    // Chunked: a single 31k-row insert exceeds the driver's parameter limit.
    const CHUNK = 2000
    for (let i = 0; i < rows.length; i += CHUNK) {
      await prisma.scriptureVerse.createMany({ data: rows.slice(i, i + CHUNK) })
      console.log(`  seeded ${Math.min(i + CHUNK, rows.length)}/${rows.length}`)
    }

    const count = await prisma.scriptureVerse.count({ where: { translation: TRANSLATION } })
    console.log(`Done. ${count} verses in ${TRANSLATION}.`)

    // The Scripture Intelligence Engine's curated passages, checked against
    // what was actually seeded.
    //
    // A knowledge record naming a verse the corpus does not hold looks
    // entirely healthy -- it has context, a counselling application, safety
    // limits -- and would be handed to a model in production, which would
    // build an answer around it, after which the guardrail would cut the
    // citation and leave a member with an answer whose basis had silently
    // disappeared. There is a unit test for this against the committed file;
    // this is the same question asked of the live table, which is what the
    // engine will actually read.
    //
    // Reported rather than thrown: the corpus itself is sound at this point,
    // and failing the seed would leave the guardrail with no verses at all,
    // which is strictly worse than a logged warning about a curated record.
    const curated = curatedCitations()
    const present = new Set<string>()
    for (const citation of curated) {
      const parsed = normaliseCitation(citation)
      if (!parsed) continue
      const row = await prisma.scriptureVerse.findFirst({
        where: {
          translation: TRANSLATION,
          book: parsed.book,
          chapter: parsed.chapter,
          verse: parsed.verse,
        },
        select: { id: true },
      })
      if (row) present.add(citation)
    }
    const missing = recordsMissingFromCorpus(present)
    if (missing.length > 0) {
      console.error(
        `WARNING: ${missing.length} SIE passage record(s) cite a verse this corpus does not hold:`
      )
      for (const citation of missing) console.error(`  - ${citation}`)
      console.error('Fix the record or seed a translation that holds the verse.')
    } else {
      console.log(`All ${curated.length} SIE curated passages resolve against ${TRANSLATION}.`)
    }
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
