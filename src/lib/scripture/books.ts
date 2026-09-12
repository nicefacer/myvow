/**
 * The 66-book Protestant canon, and every spelling a citation might use.
 *
 * Pure by design, like src/lib/safety/matcher.ts: no database, no network, no
 * clock. Book resolution is the foundation the whole guardrail stands on, so
 * every branch has to be reachable from a unit test.
 *
 * The eBible codes below are NOT standard USFM. eBible's verse-per-line export
 * uses JOH for John where USFM uses JHN, MAR for Mark, PHI for Philippians,
 * SOL for Song of Solomon, JOE for Joel. Assuming USFM would silently drop
 * those books at seed time, and every citation to them would then fail
 * verification -- a guardrail that looks healthy while quietly refusing to
 * quote the Gospel of John.
 */

/** Canonical name, paired with the eBible code used in the corpus file. */
const BOOKS: ReadonlyArray<{ code: string; name: string; aliases: string[] }> = [
  { code: 'GEN', name: 'Genesis', aliases: ['gen', 'ge', 'gn'] },
  { code: 'EXO', name: 'Exodus', aliases: ['exo', 'ex', 'exod'] },
  { code: 'LEV', name: 'Leviticus', aliases: ['lev', 'le', 'lv'] },
  { code: 'NUM', name: 'Numbers', aliases: ['num', 'nu', 'nm', 'nb'] },
  { code: 'DEU', name: 'Deuteronomy', aliases: ['deu', 'dt', 'deut'] },
  { code: 'JOS', name: 'Joshua', aliases: ['jos', 'josh', 'jsh'] },
  { code: 'JDG', name: 'Judges', aliases: ['jdg', 'judg', 'jg'] },
  { code: 'RUT', name: 'Ruth', aliases: ['rut', 'ru', 'rth'] },
  { code: '1SA', name: '1 Samuel', aliases: ['1sa', '1sam', '1s'] },
  { code: '2SA', name: '2 Samuel', aliases: ['2sa', '2sam', '2s'] },
  { code: '1KI', name: '1 Kings', aliases: ['1ki', '1kg', '1kgs'] },
  { code: '2KI', name: '2 Kings', aliases: ['2ki', '2kg', '2kgs'] },
  { code: '1CH', name: '1 Chronicles', aliases: ['1ch', '1chr', '1chron'] },
  { code: '2CH', name: '2 Chronicles', aliases: ['2ch', '2chr', '2chron'] },
  { code: 'EZR', name: 'Ezra', aliases: ['ezr', 'ez'] },
  { code: 'NEH', name: 'Nehemiah', aliases: ['neh', 'ne'] },
  { code: 'EST', name: 'Esther', aliases: ['est', 'es', 'esth'] },
  { code: 'JOB', name: 'Job', aliases: ['job', 'jb'] },
  { code: 'PSA', name: 'Psalms', aliases: ['psa', 'ps', 'psalm', 'psm', 'pss'] },
  { code: 'PRO', name: 'Proverbs', aliases: ['pro', 'pr', 'prov', 'prv'] },
  { code: 'ECC', name: 'Ecclesiastes', aliases: ['ecc', 'ec', 'eccl'] },
  { code: 'SOL', name: 'Song of Solomon', aliases: ['sol', 'sng', 'song', 'sos', 'canticles', 'song of songs'] },
  // 'is' and 'am' are omitted from Isaiah and Amos below: they are ordinary
  // English words, and prose scanning would read "the ratio is 3:5" as a
  // citation to Isaiah 3:5. An abbreviation that is also a common word belongs
  // to no book, for the same reason 'hb' belongs to neither Habakkuk nor
  // Hebrews.
  { code: 'ISA', name: 'Isaiah', aliases: ['isa'] },
  { code: 'JER', name: 'Jeremiah', aliases: ['jer', 'je', 'jr'] },
  { code: 'LAM', name: 'Lamentations', aliases: ['lam', 'la'] },
  { code: 'EZE', name: 'Ezekiel', aliases: ['eze', 'ezk', 'ezek'] },
  { code: 'DAN', name: 'Daniel', aliases: ['dan', 'da', 'dn'] },
  { code: 'HOS', name: 'Hosea', aliases: ['hos', 'ho'] },
  { code: 'JOE', name: 'Joel', aliases: ['joe', 'jol', 'jl'] },
  { code: 'AMO', name: 'Amos', aliases: ['amo'] },
  { code: 'OBA', name: 'Obadiah', aliases: ['oba', 'ob', 'obad'] },
  { code: 'JON', name: 'Jonah', aliases: ['jon', 'jnh'] },
  { code: 'MIC', name: 'Micah', aliases: ['mic', 'mc'] },
  { code: 'NAH', name: 'Nahum', aliases: ['nah', 'na'] },
  // 'hb' is deliberately absent from both Habakkuk and Hebrews: it is a
  // genuinely ambiguous abbreviation, and this module returns null rather than
  // guessing. A silent wrong-book resolution is worse than no resolution.
  { code: 'HAB', name: 'Habakkuk', aliases: ['hab'] },
  { code: 'ZEP', name: 'Zephaniah', aliases: ['zep', 'zph', 'zeph'] },
  { code: 'HAG', name: 'Haggai', aliases: ['hag', 'hg'] },
  { code: 'ZEC', name: 'Zechariah', aliases: ['zec', 'zch', 'zech'] },
  { code: 'MAL', name: 'Malachi', aliases: ['mal', 'ml'] },
  { code: 'MAT', name: 'Matthew', aliases: ['mat', 'mt', 'matt'] },
  { code: 'MAR', name: 'Mark', aliases: ['mar', 'mrk', 'mk', 'mr'] },
  { code: 'LUK', name: 'Luke', aliases: ['luk', 'lk', 'lu'] },
  { code: 'JOH', name: 'John', aliases: ['joh', 'jhn', 'jn'] },
  { code: 'ACT', name: 'Acts', aliases: ['act', 'ac'] },
  { code: 'ROM', name: 'Romans', aliases: ['rom', 'ro', 'rm'] },
  { code: '1CO', name: '1 Corinthians', aliases: ['1co', '1cor'] },
  { code: '2CO', name: '2 Corinthians', aliases: ['2co', '2cor'] },
  { code: 'GAL', name: 'Galatians', aliases: ['gal', 'ga'] },
  { code: 'EPH', name: 'Ephesians', aliases: ['eph', 'ep'] },
  { code: 'PHI', name: 'Philippians', aliases: ['phi', 'php', 'phil', 'pp'] },
  { code: 'COL', name: 'Colossians', aliases: ['col', 'cl'] },
  { code: '1TH', name: '1 Thessalonians', aliases: ['1th', '1thes', '1thess'] },
  { code: '2TH', name: '2 Thessalonians', aliases: ['2th', '2thes', '2thess'] },
  { code: '1TI', name: '1 Timothy', aliases: ['1ti', '1tim'] },
  { code: '2TI', name: '2 Timothy', aliases: ['2ti', '2tim'] },
  { code: 'TIT', name: 'Titus', aliases: ['tit', 'ti'] },
  { code: 'PHM', name: 'Philemon', aliases: ['phm', 'phlm', 'pm'] },
  { code: 'HEB', name: 'Hebrews', aliases: ['heb'] },
  { code: 'JAM', name: 'James', aliases: ['jam', 'jas', 'jm'] },
  { code: '1PE', name: '1 Peter', aliases: ['1pe', '1pet', '1pt'] },
  { code: '2PE', name: '2 Peter', aliases: ['2pe', '2pet', '2pt'] },
  { code: '1JO', name: '1 John', aliases: ['1jo', '1jn', '1joh'] },
  { code: '2JO', name: '2 John', aliases: ['2jo', '2jn', '2joh'] },
  { code: '3JO', name: '3 John', aliases: ['3jo', '3jn', '3joh'] },
  { code: 'JUD', name: 'Jude', aliases: ['jud', 'jde'] },
  { code: 'REV', name: 'Revelation', aliases: ['rev', 're', 'rv', 'revelations'] },
]

export const CANONICAL_BOOKS: readonly string[] = BOOKS.map((b) => b.name)
export const EBIBLE_CODES: readonly string[] = BOOKS.map((b) => b.code)

/** Lowercased, whitespace- and punctuation-free, with ordinals digitised. */
function key(input: string): string {
  return input
    .toLowerCase()
    .replace(/^1st\s+/, '1 ')
    .replace(/^2nd\s+/, '2 ')
    .replace(/^3rd\s+/, '3 ')
    .replace(/^first\s+/, '1 ')
    .replace(/^second\s+/, '2 ')
    .replace(/^third\s+/, '3 ')
    .replace(/^i{3}\s+/, '3 ')
    .replace(/^i{2}\s+/, '2 ')
    .replace(/^i\s+/, '1 ')
    .replace(/[.\s]/g, '')
}

/**
 * Built with an explicit collision check rather than `new Map(pairs)`.
 *
 * The obvious construction silently lets a later book overwrite an earlier
 * one's spelling -- 'hb' claimed by both Habakkuk and Hebrews would resolve to
 * whichever came last. That is a wrong, confident answer, which is precisely
 * the failure this module is built to avoid, and it is invisible unless a test
 * happens to try that exact string.
 *
 * Throwing at import time makes the mistake impossible to ship: a duplicate
 * spelling fails the entire test suite on the first import, loudly, naming
 * both books. If a genuinely ambiguous abbreviation comes up, the answer is to
 * give it to neither book and let resolveBook return null.
 */
const LOOKUP: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>()
  for (const b of BOOKS) {
    for (const form of [b.code, b.name, ...b.aliases]) {
      const k = key(form)
      const prior = map.get(k)
      if (prior && prior !== b.name) {
        throw new Error(
          `Ambiguous scripture book spelling ${JSON.stringify(form)}: claimed by both ` +
            `${prior} and ${b.name}. Give it to neither -- resolveBook must return null ` +
            `rather than silently pick one.`
        )
      }
      map.set(k, b.name)
    }
  }
  return map
})()

/**
 * Resolves any accepted spelling to the canonical book name.
 *
 * Returns null rather than guessing. A wrong guess here would admit a citation
 * to the allowlist that retrieval never supplied, which is the exact failure
 * this module exists to prevent.
 */
export function resolveBook(input: string): string | null {
  if (!input) return null
  return LOOKUP.get(key(input)) ?? null
}
