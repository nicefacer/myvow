/**
 * Canon membership, and the difference between "not here" and "no such book".
 *
 * Before this, resolveBook knew 66 books and nothing else, so a Catholic
 * parish citing Sirach 3 had its citation cut by a guardrail that was working
 * exactly as designed and was simply wrong about the world. Carrying canons as
 * data is what lets the same guardrail answer for more than one tradition
 * without loosening anything: a citation still has to resolve, and it still
 * has to have been retrieved.
 *
 * Pure: no database, no clock. The import-time collision check runs when this
 * file imports the module, so an ambiguous spelling introduced in any canon
 * fails here loudly rather than resolving to whichever book was listed last.
 */
import {
  CANON_IDS,
  resolveBookCode,
  ALL_KNOWN_BOOKS,
  booksForCanon,
  codesForCanon,
  bookStatus,
  resolveBook,
  type CanonId,
} from '@/lib/scripture/books'

describe('canon membership', () => {
  it('keeps the Protestant canon at 66 books', () => {
    expect(booksForCanon('PROTESTANT')).toHaveLength(66)
    expect(codesForCanon('PROTESTANT')).toHaveLength(66)
  })

  it('gives Rome and the East everything the Protestant canon has, and more', () => {
    const protestant = booksForCanon('PROTESTANT')
    for (const canon of ['CATHOLIC', 'ORTHODOX'] as CanonId[]) {
      const books = booksForCanon(canon)
      for (const name of protestant) expect(books).toContain(name)
      expect(books.length).toBeGreaterThan(protestant.length)
    }
  })

  it('gives the East everything Rome has, and more', () => {
    const catholic = booksForCanon('CATHOLIC')
    const orthodox = booksForCanon('ORTHODOX')
    for (const name of catholic) expect(orthodox).toContain(name)
    expect(orthodox.length).toBeGreaterThan(catholic.length)
  })

  it('declares no book twice within a canon', () => {
    for (const canon of CANON_IDS) {
      const books = booksForCanon(canon)
      expect(new Set(books).size).toBe(books.length)
      const codes = codesForCanon(canon)
      expect(new Set(codes).size).toBe(codes.length)
    }
  })

  it('every known book belongs to at least one canon', () => {
    for (const name of ALL_KNOWN_BOOKS) {
      expect(CANON_IDS.some((c) => booksForCanon(c).includes(name))).toBe(true)
    }
  })
})

describe('resolveBook is scoped to its canon', () => {
  it('resolves the deuterocanon for Rome and the East but not for Protestants', () => {
    for (const spelling of ['Sirach', 'Tobit', 'Judith', 'Wisdom', '1 Maccabees']) {
      expect(resolveBook(spelling, 'CATHOLIC')).not.toBeNull()
      expect(resolveBook(spelling, 'ORTHODOX')).not.toBeNull()
      expect(resolveBook(spelling, 'PROTESTANT')).toBeNull()
    }
  })

  it('resolves the eastern books for the East only', () => {
    for (const spelling of ['3 Maccabees', 'Psalm 151', 'Prayer of Manasseh']) {
      expect(resolveBook(spelling, 'ORTHODOX')).not.toBeNull()
      expect(resolveBook(spelling, 'CATHOLIC')).toBeNull()
      expect(resolveBook(spelling, 'PROTESTANT')).toBeNull()
    }
  })

  it('resolves the shared 66 in every canon', () => {
    for (const canon of CANON_IDS) {
      expect(resolveBook('Ephesians', canon)).toBe('Ephesians')
      expect(resolveBook('eph', canon)).toBe('Ephesians')
      expect(resolveBook('JOH', canon)).toBe('John')
    }
  })

  it('accepts Ecclesiasticus for Sirach without touching Ecclesiastes', () => {
    expect(resolveBook('Ecclesiasticus', 'CATHOLIC')).toBe('Sirach')
    expect(resolveBook('Ecclesiastes', 'CATHOLIC')).toBe('Ecclesiastes')
    expect(resolveBook('ecc', 'CATHOLIC')).toBe('Ecclesiastes')
  })

  // Judith and Jude are different books and 'jud' has belonged to Jude since
  // before Judith existed in this registry. The import-time collision check
  // would throw if Judith had claimed it.
  it('REGRESSION: Judith never takes a spelling that belongs to Jude', () => {
    for (const canon of CANON_IDS) {
      expect(resolveBook('jud', canon)).toBe('Jude')
      expect(resolveBook('jde', canon)).toBe('Jude')
    }
    expect(resolveBook('jdt', 'CATHOLIC')).toBe('Judith')
  })

  // The numbering trap. "1 Esdras" is the Greek Esdras in Septuagint
  // numbering, 3 Esdras in the Vulgate, and Ezra in Douay-Rheims. Scoping to
  // ORTHODOX is what makes the spelling safe; the Vulgate numbering is given
  // to no book at all, like 'hb'.
  it('REGRESSION: Vulgate Esdras numbering resolves to nothing', () => {
    for (const canon of CANON_IDS) {
      expect(resolveBook('3 Esdras', canon)).toBeNull()
      expect(resolveBook('4 Esdras', canon)).toBeNull()
    }
    expect(resolveBook('1 Esdras', 'ORTHODOX')).toBe('1 Esdras')
    expect(resolveBook('1 Esdras', 'PROTESTANT')).toBeNull()
  })

  // 'man' is an ordinary English word; prose scanning would read "the man 3:5"
  // as a citation. Same reasoning as 'is' for Isaiah and 'am' for Amos.
  it('REGRESSION: common English words are not book abbreviations', () => {
    for (const canon of CANON_IDS) {
      expect(resolveBook('man', canon)).toBeNull()
      expect(resolveBook('is', canon)).toBeNull()
      expect(resolveBook('am', canon)).toBeNull()
      expect(resolveBook('hb', canon)).toBeNull()
    }
  })

  it('returns null for an empty or unknown spelling in every canon', () => {
    for (const canon of CANON_IDS) {
      expect(resolveBook('', canon)).toBeNull()
      expect(resolveBook('Hezekiah', canon)).toBeNull()
    }
  })
})

describe('bookStatus', () => {
  // The distinction this task exists for. Both answers refuse the citation,
  // but only one of them is true, and an administrator can act on the right
  // one.
  it('tells a book of another canon apart from no book at all', () => {
    expect(bookStatus('Sirach', 'PROTESTANT')).toBe('OUTSIDE_CANON')
    expect(bookStatus('Hezekiah', 'PROTESTANT')).toBe('UNKNOWN')
    expect(bookStatus('Sirach', 'CATHOLIC')).toBe('IN_CANON')
  })

  it('reports the eastern books as outside the Roman canon, not unknown', () => {
    expect(bookStatus('3 Maccabees', 'CATHOLIC')).toBe('OUTSIDE_CANON')
    expect(bookStatus('3 Maccabees', 'ORTHODOX')).toBe('IN_CANON')
  })

  it('reports the shared 66 as in canon everywhere', () => {
    for (const canon of CANON_IDS) {
      expect(bookStatus('Ephesians', canon)).toBe('IN_CANON')
    }
  })

  // An ambiguous spelling belongs to no book, so it is UNKNOWN rather than
  // OUTSIDE_CANON: there is nothing it is outside of.
  it('reports an ambiguous spelling as unknown', () => {
    expect(bookStatus('hb', 'PROTESTANT')).toBe('UNKNOWN')
    expect(bookStatus('3 Esdras', 'ORTHODOX')).toBe('UNKNOWN')
  })

  it('reports an empty spelling as unknown rather than throwing', () => {
    expect(bookStatus('', 'PROTESTANT')).toBe('UNKNOWN')
  })
})

describe('codes are machine input, prose is not', () => {
  // The bug this separation exists for. 'MAN' is the corpus code for the
  // Prayer of Manasseh and, lowercased, an ordinary English word. While codes
  // and prose shared one lookup, resolveBook('man') answered "Prayer of
  // Manasseh", which would read "the man 3:5" in a member's message as a
  // citation.
  it('REGRESSION: a code that is an English word resolves as a code but not in prose', () => {
    expect(resolveBookCode('MAN', 'ORTHODOX')).toBe('Prayer of Manasseh')
    expect(resolveBook('man', 'ORTHODOX')).toBeNull()
    expect(resolveBook('MAN', 'ORTHODOX')).toBeNull()
  })

  it('resolves every declared code of every canon', () => {
    for (const canon of CANON_IDS) {
      for (const code of codesForCanon(canon)) {
        expect(resolveBookCode(code, canon)).not.toBeNull()
      }
    }
  })

  it('refuses a code from a canon that does not receive it', () => {
    expect(resolveBookCode('SIR', 'CATHOLIC')).toBe('Sirach')
    expect(resolveBookCode('SIR', 'PROTESTANT')).toBeNull()
    expect(resolveBookCode('3MA', 'CATHOLIC')).toBeNull()
  })

  it('refuses an empty or unknown code', () => {
    expect(resolveBookCode('', 'PROTESTANT')).toBeNull()
    expect(resolveBookCode('ZZZ', 'PROTESTANT')).toBeNull()
  })
})
