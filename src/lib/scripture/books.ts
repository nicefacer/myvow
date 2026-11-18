/**
 * The books of Scripture, which canon each belongs to, and every spelling a
 * citation might use.
 *
 * Pure by design, like src/lib/safety/matcher.ts: no database, no network, no
 * clock. Book resolution is the foundation the whole guardrail stands on, so
 * every branch has to be reachable from a unit test.
 *
 * CANON IS A PARAMETER, NOT A DEFAULT. resolveBook requires one. A caller that
 * does not know whose library it is reading has a bug, and an implicit
 * Protestant default is exactly that bug: it is what made a Catholic parish's
 * citation to Sirach disappear from an answer with the guardrail reporting
 * itself healthy.
 *
 * Resolution is scoped to the canon because a spelling can name different
 * books in different traditions. "1 Esdras" is the clearest case: in
 * Septuagint numbering it is the Greek Esdras, in the Vulgate that same book
 * is 3 Esdras, and in Douay-Rheims "1 Esdras" is Ezra. Scoping the lookup
 * means each canon answers for its own books and nothing has to guess across
 * traditions.
 *
 * The eBible codes for the 66 Protestant books are NOT standard USFM. eBible's
 * verse-per-line export uses JOH for John where USFM uses JHN, MAR for Mark,
 * PHI for Philippians, SOL for Song of Solomon, JOE for Joel. Assuming USFM
 * would silently drop those books at seed time, and every citation to them
 * would then fail verification -- a guardrail that looks healthy while quietly
 * refusing to quote the Gospel of John.
 *
 * THE DEUTEROCANONICAL CODES BELOW ARE UNVERIFIED. They follow the usual USFM
 * spellings, but no deuterocanonical corpus is in this tree yet: the only
 * corpus file is web-protestant.txt.gz, which holds the 66 books and nothing
 * else. Whichever edition is obtained must be checked against these codes
 * before it is seeded, exactly as the eBible divergence above had to be, or a
 * dozen books seed empty and every citation to them fails verification. Until
 * then those books resolve (so a citation to them can be recognised and
 * reported as outside the active canon rather than as gibberish) but nothing
 * can quote them, because no verse text exists to check a quotation against.
 */

/** The canons this module knows. */
export type CanonId = 'PROTESTANT' | 'CATHOLIC' | 'ORTHODOX'

export const CANON_IDS: readonly CanonId[] = ['PROTESTANT', 'CATHOLIC', 'ORTHODOX']

/** Shared by every tradition here: the 66 books. */
const ALL_CANONS: CanonId[] = ['PROTESTANT', 'CATHOLIC', 'ORTHODOX']
/** The deuterocanon received by both Rome and the East. */
const DEUTERO: CanonId[] = ['CATHOLIC', 'ORTHODOX']
/** Received in the East only. */
const EAST: CanonId[] = ['ORTHODOX']

/**
 * Canonical name, the corpus code, accepted spellings, and the canons that
 * receive it.
 */
const BOOKS: ReadonlyArray<{
  code: string
  name: string
  aliases: string[]
  canons: CanonId[]
}> = [
  { code: 'GEN', name: 'Genesis', aliases: ['gen', 'ge', 'gn'], canons: ALL_CANONS },
  { code: 'EXO', name: 'Exodus', aliases: ['exo', 'ex', 'exod'], canons: ALL_CANONS },
  { code: 'LEV', name: 'Leviticus', aliases: ['lev', 'le', 'lv'], canons: ALL_CANONS },
  { code: 'NUM', name: 'Numbers', aliases: ['num', 'nu', 'nm', 'nb'], canons: ALL_CANONS },
  { code: 'DEU', name: 'Deuteronomy', aliases: ['deu', 'dt', 'deut'], canons: ALL_CANONS },
  { code: 'JOS', name: 'Joshua', aliases: ['jos', 'josh', 'jsh'], canons: ALL_CANONS },
  { code: 'JDG', name: 'Judges', aliases: ['jdg', 'judg', 'jg'], canons: ALL_CANONS },
  { code: 'RUT', name: 'Ruth', aliases: ['rut', 'ru', 'rth'], canons: ALL_CANONS },
  { code: '1SA', name: '1 Samuel', aliases: ['1sa', '1sam', '1s'], canons: ALL_CANONS },
  { code: '2SA', name: '2 Samuel', aliases: ['2sa', '2sam', '2s'], canons: ALL_CANONS },
  { code: '1KI', name: '1 Kings', aliases: ['1ki', '1kg', '1kgs'], canons: ALL_CANONS },
  { code: '2KI', name: '2 Kings', aliases: ['2ki', '2kg', '2kgs'], canons: ALL_CANONS },
  { code: '1CH', name: '1 Chronicles', aliases: ['1ch', '1chr', '1chron'], canons: ALL_CANONS },
  { code: '2CH', name: '2 Chronicles', aliases: ['2ch', '2chr', '2chron'], canons: ALL_CANONS },
  { code: 'EZR', name: 'Ezra', aliases: ['ezr', 'ez'], canons: ALL_CANONS },
  { code: 'NEH', name: 'Nehemiah', aliases: ['neh', 'ne'], canons: ALL_CANONS },
  { code: 'EST', name: 'Esther', aliases: ['est', 'es', 'esth'], canons: ALL_CANONS },
  { code: 'JOB', name: 'Job', aliases: ['job', 'jb'], canons: ALL_CANONS },
  { code: 'PSA', name: 'Psalms', aliases: ['psa', 'ps', 'psalm', 'psm', 'pss'], canons: ALL_CANONS },
  { code: 'PRO', name: 'Proverbs', aliases: ['pro', 'pr', 'prov', 'prv'], canons: ALL_CANONS },
  { code: 'ECC', name: 'Ecclesiastes', aliases: ['ecc', 'ec', 'eccl'], canons: ALL_CANONS },
  { code: 'SOL', name: 'Song of Solomon', aliases: ['sol', 'sng', 'song', 'sos', 'canticles', 'song of songs'], canons: ALL_CANONS },
  // 'is' and 'am' are omitted from Isaiah and Amos below: they are ordinary
  // English words, and prose scanning would read "the ratio is 3:5" as a
  // citation to Isaiah 3:5. An abbreviation that is also a common word belongs
  // to no book, for the same reason 'hb' belongs to neither Habakkuk nor
  // Hebrews.
  { code: 'ISA', name: 'Isaiah', aliases: ['isa'], canons: ALL_CANONS },
  { code: 'JER', name: 'Jeremiah', aliases: ['jer', 'je', 'jr'], canons: ALL_CANONS },
  { code: 'LAM', name: 'Lamentations', aliases: ['lam', 'la'], canons: ALL_CANONS },
  { code: 'EZE', name: 'Ezekiel', aliases: ['eze', 'ezk', 'ezek'], canons: ALL_CANONS },
  { code: 'DAN', name: 'Daniel', aliases: ['dan', 'da', 'dn'], canons: ALL_CANONS },
  { code: 'HOS', name: 'Hosea', aliases: ['hos', 'ho'], canons: ALL_CANONS },
  { code: 'JOE', name: 'Joel', aliases: ['joe', 'jol', 'jl'], canons: ALL_CANONS },
  { code: 'AMO', name: 'Amos', aliases: ['amo'], canons: ALL_CANONS },
  { code: 'OBA', name: 'Obadiah', aliases: ['oba', 'ob', 'obad'], canons: ALL_CANONS },
  { code: 'JON', name: 'Jonah', aliases: ['jon', 'jnh'], canons: ALL_CANONS },
  { code: 'MIC', name: 'Micah', aliases: ['mic', 'mc'], canons: ALL_CANONS },
  { code: 'NAH', name: 'Nahum', aliases: ['nah', 'na'], canons: ALL_CANONS },
  // 'hb' is deliberately absent from both Habakkuk and Hebrews: it is a
  // genuinely ambiguous abbreviation, and this module returns null rather than
  // guessing. A silent wrong-book resolution is worse than no resolution.
  { code: 'HAB', name: 'Habakkuk', aliases: ['hab'], canons: ALL_CANONS },
  { code: 'ZEP', name: 'Zephaniah', aliases: ['zep', 'zph', 'zeph'], canons: ALL_CANONS },
  { code: 'HAG', name: 'Haggai', aliases: ['hag', 'hg'], canons: ALL_CANONS },
  { code: 'ZEC', name: 'Zechariah', aliases: ['zec', 'zch', 'zech'], canons: ALL_CANONS },
  { code: 'MAL', name: 'Malachi', aliases: ['mal', 'ml'], canons: ALL_CANONS },
  { code: 'MAT', name: 'Matthew', aliases: ['mat', 'mt', 'matt'], canons: ALL_CANONS },
  { code: 'MAR', name: 'Mark', aliases: ['mar', 'mrk', 'mk', 'mr'], canons: ALL_CANONS },
  { code: 'LUK', name: 'Luke', aliases: ['luk', 'lk', 'lu'], canons: ALL_CANONS },
  { code: 'JOH', name: 'John', aliases: ['joh', 'jhn', 'jn'], canons: ALL_CANONS },
  { code: 'ACT', name: 'Acts', aliases: ['act', 'ac'], canons: ALL_CANONS },
  { code: 'ROM', name: 'Romans', aliases: ['rom', 'ro', 'rm'], canons: ALL_CANONS },
  { code: '1CO', name: '1 Corinthians', aliases: ['1co', '1cor'], canons: ALL_CANONS },
  { code: '2CO', name: '2 Corinthians', aliases: ['2co', '2cor'], canons: ALL_CANONS },
  { code: 'GAL', name: 'Galatians', aliases: ['gal', 'ga'], canons: ALL_CANONS },
  { code: 'EPH', name: 'Ephesians', aliases: ['eph', 'ep'], canons: ALL_CANONS },
  { code: 'PHI', name: 'Philippians', aliases: ['phi', 'php', 'phil', 'pp'], canons: ALL_CANONS },
  { code: 'COL', name: 'Colossians', aliases: ['col', 'cl'], canons: ALL_CANONS },
  { code: '1TH', name: '1 Thessalonians', aliases: ['1th', '1thes', '1thess'], canons: ALL_CANONS },
  { code: '2TH', name: '2 Thessalonians', aliases: ['2th', '2thes', '2thess'], canons: ALL_CANONS },
  { code: '1TI', name: '1 Timothy', aliases: ['1ti', '1tim'], canons: ALL_CANONS },
  { code: '2TI', name: '2 Timothy', aliases: ['2ti', '2tim'], canons: ALL_CANONS },
  { code: 'TIT', name: 'Titus', aliases: ['tit', 'ti'], canons: ALL_CANONS },
  { code: 'PHM', name: 'Philemon', aliases: ['phm', 'phlm', 'pm'], canons: ALL_CANONS },
  { code: 'HEB', name: 'Hebrews', aliases: ['heb'], canons: ALL_CANONS },
  { code: 'JAM', name: 'James', aliases: ['jam', 'jas', 'jm'], canons: ALL_CANONS },
  { code: '1PE', name: '1 Peter', aliases: ['1pe', '1pet', '1pt'], canons: ALL_CANONS },
  { code: '2PE', name: '2 Peter', aliases: ['2pe', '2pet', '2pt'], canons: ALL_CANONS },
  { code: '1JO', name: '1 John', aliases: ['1jo', '1jn', '1joh'], canons: ALL_CANONS },
  { code: '2JO', name: '2 John', aliases: ['2jo', '2jn', '2joh'], canons: ALL_CANONS },
  { code: '3JO', name: '3 John', aliases: ['3jo', '3jn', '3joh'], canons: ALL_CANONS },
  { code: 'JUD', name: 'Jude', aliases: ['jud', 'jde'], canons: ALL_CANONS },
  { code: 'REV', name: 'Revelation', aliases: ['rev', 're', 'rv', 'revelations'], canons: ALL_CANONS },

  // --- Deuterocanonical: received by Rome and the East -------------------
  //
  // 'jud' and 'jde' are NOT given to Judith: they belong to Jude, and the
  // collision check below would throw if they were. 'jdt' is unambiguous.
  { code: 'TOB', name: 'Tobit', aliases: ['tob', 'tb', 'tobias'], canons: DEUTERO },
  { code: 'JDT', name: 'Judith', aliases: ['jdt'], canons: DEUTERO },
  // Wisdom of Solomon. 'ws' is omitted as too short to be distinctive.
  { code: 'WIS', name: 'Wisdom', aliases: ['wis', 'wisd', 'wisdomofsolomon'], canons: DEUTERO },
  // Ecclesiasticus is the Vulgate title for the same book, and is close enough
  // to Ecclesiastes that both spellings are listed in full rather than
  // abbreviated: 'ecc' already belongs to Ecclesiastes.
  { code: 'SIR', name: 'Sirach', aliases: ['sir', 'ecclesiasticus', 'bensira'], canons: DEUTERO },
  // In Catholic editions the Letter of Jeremiah is Baruch chapter 6; in Greek
  // manuscripts and Orthodox editions it stands alone (LJE below). A citation
  // to "Baruch 6" therefore resolves here under either canon, which is what a
  // reader of a Catholic Bible would expect.
  { code: 'BAR', name: 'Baruch', aliases: ['bar', 'bru'], canons: DEUTERO },
  { code: '1MA', name: '1 Maccabees', aliases: ['1ma', '1mac', '1macc'], canons: DEUTERO },
  { code: '2MA', name: '2 Maccabees', aliases: ['2ma', '2mac', '2macc'], canons: DEUTERO },
  // The Greek additions. In Catholic and Orthodox Bibles these sit inside
  // Esther and Daniel rather than standing as separate books, so a citation
  // usually arrives as "Daniel 13" and resolves to Daniel. They are listed
  // because editions that print them separately exist, and a reference to
  // Susanna should be recognised rather than read as an unknown book.
  { code: 'ESG', name: 'Greek Esther', aliases: ['esg', 'greekesther', 'estherGreek'], canons: DEUTERO },
  { code: 'S3Y', name: 'Prayer of Azariah', aliases: ['s3y', 'prayerofazariah', 'songofthethree', 'songofthethreeyoungmen'], canons: DEUTERO },
  { code: 'SUS', name: 'Susanna', aliases: ['sus', 'susanna'], canons: DEUTERO },
  { code: 'BEL', name: 'Bel and the Dragon', aliases: ['bel', 'belandthedragon'], canons: DEUTERO },

  // --- Received in the East ----------------------------------------------
  //
  // "1 Esdras" is the Septuagint's Greek Esdras. The same book is 3 Esdras in
  // the Vulgate, and in Douay-Rheims "1 Esdras" names Ezra instead. Scoping
  // the lookup to ORTHODOX is what makes the spelling safe here; '3esdras' and
  // '4esdras' are deliberately given to no book, like 'hb', because their
  // referent depends on a numbering this module does not know the reader is
  // using.
  { code: '1ES', name: '1 Esdras', aliases: ['1es', '1esd', 'greekesdras', 'esdrasa'], canons: EAST },
  { code: '2ES', name: '2 Esdras', aliases: ['2es', '2esd', '4ezra'], canons: EAST },
  // 'man' is omitted deliberately: it is an ordinary English word, and prose
  // scanning would read "the man 3:5" as a citation. Same reasoning as 'is'
  // for Isaiah and 'am' for Amos.
  { code: 'MAN', name: 'Prayer of Manasseh', aliases: ['prman', 'prayerofmanasseh', 'manasseh'], canons: EAST },
  { code: 'PS2', name: 'Psalm 151', aliases: ['ps151', 'psalm151'], canons: EAST },
  { code: '3MA', name: '3 Maccabees', aliases: ['3ma', '3mac', '3macc'], canons: EAST },
  // An appendix in most Greek Orthodox editions rather than part of the canon
  // proper. Listed so a citation is recognised; whether it is offered is a
  // question for the owner's tradition profile, not for this module.
  { code: '4MA', name: '4 Maccabees', aliases: ['4ma', '4mac', '4macc'], canons: EAST },
  { code: 'LJE', name: 'Letter of Jeremiah', aliases: ['lje', 'letterofjeremiah', 'epistleofjeremiah'], canons: EAST },
]

/** Every book this module knows, in any canon. Not a canon itself. */
export const ALL_KNOWN_BOOKS: readonly string[] = BOOKS.map((b) => b.name)

/** The book names a canon receives, in canonical order. */
export function booksForCanon(canon: CanonId): readonly string[] {
  return BOOKS.filter((b) => b.canons.includes(canon)).map((b) => b.name)
}

/** The corpus codes a canon receives, in canonical order. */
export function codesForCanon(canon: CanonId): readonly string[] {
  return BOOKS.filter((b) => b.canons.includes(canon)).map((b) => b.code)
}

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
/**
 * Spellings that must never resolve from prose, whatever claims them.
 *
 * A corpus code is machine input; a book name in prose is not. 'MAN' is the
 * code for the Prayer of Manasseh and also, lowercased, an ordinary English
 * word, so admitting it to the prose lookup would read "the man 3:5" as a
 * citation. The same reasoning already keeps 'is' off Isaiah and 'am' off
 * Amos, and it has to cover codes now that codes exist for books whose codes
 * collide with English.
 *
 * This only blocks PROSE resolution. resolveBookCode still answers for the
 * seeder, which reads codes from a corpus file and is not scanning English.
 */
const BLOCKED_IN_PROSE: ReadonlySet<string> = new Set(['man'])

const LOOKUP_BY_CANON: ReadonlyMap<CanonId, ReadonlyMap<string, string>> = (() => {
  const byCanon = new Map<CanonId, Map<string, string>>()
  for (const canon of CANON_IDS) byCanon.set(canon, new Map())

  for (const b of BOOKS) {
    for (const canon of b.canons) {
      const map = byCanon.get(canon)
      if (!map) throw new Error(`Book ${b.name} names an unknown canon ${canon}.`)
      for (const form of [b.code, b.name, ...b.aliases]) {
        if (BLOCKED_IN_PROSE.has(key(form))) continue
        const k = key(form)
        const prior = map.get(k)
        if (prior && prior !== b.name) {
          throw new Error(
            `Ambiguous scripture book spelling ${JSON.stringify(form)} in the ${canon} ` +
              `canon: claimed by both ${prior} and ${b.name}. Give it to neither -- ` +
              `resolveBook must return null rather than silently pick one.`
          )
        }
        map.set(k, b.name)
      }
    }
  }
  return byCanon
})()

/** Every spelling any canon accepts, for telling "not here" from "no such book". */
const KNOWN_ANYWHERE: ReadonlySet<string> = (() => {
  const all = new Set<string>()
  for (const b of BOOKS) {
    for (const form of [b.code, b.name, ...b.aliases]) {
      if (BLOCKED_IN_PROSE.has(key(form))) continue
      all.add(key(form))
    }
  }
  return all
})()

/** Corpus code to book name, per canon. Exact codes only; no aliases, no prose. */
const CODES_BY_CANON: ReadonlyMap<CanonId, ReadonlyMap<string, string>> = (() => {
  const byCanon = new Map<CanonId, Map<string, string>>()
  for (const canon of CANON_IDS) byCanon.set(canon, new Map())
  for (const b of BOOKS) {
    for (const canon of b.canons) {
      const map = byCanon.get(canon)
      if (!map) throw new Error(`Book ${b.name} names an unknown canon ${canon}.`)
      const prior = map.get(b.code)
      if (prior && prior !== b.name) {
        throw new Error(
          `Duplicate corpus code ${b.code} in the ${canon} canon: claimed by both ` +
            `${prior} and ${b.name}.`
        )
      }
      map.set(b.code, b.name)
    }
  }
  return byCanon
})()

/**
 * Resolves an exact corpus code to a book name, within a canon.
 *
 * For readers of a corpus file -- the seeder, and the test that pins the
 * committed file against this registry. Separate from resolveBook because the
 * two have different safety requirements: a code is machine input and may be
 * any three characters, while a prose spelling must not swallow ordinary
 * English. Conflating them is what made 'MAN' resolve the word "man".
 */
export function resolveBookCode(code: string, canon: CanonId): string | null {
  if (!code) return null
  return CODES_BY_CANON.get(canon)?.get(code) ?? null
}

/**
 * Resolves any accepted spelling to the canonical book name, within a canon.
 *
 * Returns null rather than guessing, both for a book no canon knows and for
 * one this canon does not receive. A wrong guess here would admit a citation
 * to the allowlist that retrieval never supplied, which is the exact failure
 * this module exists to prevent.
 *
 * The canon is required. See the note at the top of this file: a default here
 * is how a Catholic parish's citation to Sirach disappeared from an answer
 * while the guardrail reported itself healthy.
 */
export function resolveBook(input: string, canon: CanonId): string | null {
  if (!input) return null
  return LOOKUP_BY_CANON.get(canon)?.get(key(input)) ?? null
}

/** Why a spelling did not resolve, which is not the same question as whether. */
export type BookStatus = 'IN_CANON' | 'OUTSIDE_CANON' | 'UNKNOWN'

/**
 * Whether a spelling names a book of this canon, a book of another, or nothing.
 *
 * The distinction is the whole point of carrying canons as data. Both outcomes
 * refuse the citation, but they are different facts about the world and the
 * reader deserves the right one: "Sirach is not in the canon your library is
 * configured for" is a statement an administrator can act on, and "there is no
 * such book" would simply be false.
 *
 * A spelling that is ambiguous within this canon reports UNKNOWN, because this
 * module gives an ambiguous spelling to no book -- see 'hb', and '3 Esdras'.
 */
export function bookStatus(input: string, canon: CanonId): BookStatus {
  if (!input) return 'UNKNOWN'
  const k = key(input)
  if (LOOKUP_BY_CANON.get(canon)?.has(k)) return 'IN_CANON'
  return KNOWN_ANYWHERE.has(k) ? 'OUTSIDE_CANON' : 'UNKNOWN'
}
