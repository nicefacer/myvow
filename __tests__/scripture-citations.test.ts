import {
  scanCitations,
  parseCitations,
  normaliseCitation,
  formatCitation,
} from '@/lib/scripture/citations'

const found = (text: string) => parseCitations(text).map(formatCitation)

describe('normaliseCitation', () => {
  it('parses a plain citation', () => {
    expect(normaliseCitation('Ephesians 5:25')).toEqual({
      book: 'Ephesians',
      chapter: 5,
      verse: 25,
    })
  })

  it.each([
    '1 Corinthians 13:4',
    '1Co 13:4',
    '1 Cor 13:4',
    'First Corinthians 13:4',
    '1st Corinthians 13:4',
    'I Corinthians 13:4',
  ])('collapses %j to one citation', (form) => {
    expect(normaliseCitation(form)).toEqual({ book: '1 Corinthians', chapter: 13, verse: 4 })
  })

  it('rejects an unknown book, a malformed reference and a zero', () => {
    expect(normaliseCitation('Hezekiah 3:1')).toBeNull()
    expect(normaliseCitation('Ephesians')).toBeNull()
    expect(normaliseCitation('Ephesians 5')).toBeNull()
    expect(normaliseCitation('')).toBeNull()
    expect(normaliseCitation('Ephesians 0:25')).toBeNull()
    expect(normaliseCitation('Ephesians 5:0')).toBeNull()
  })
})

// Every one of these was reproduced as a live defect in review: either the
// scanner found nothing where normaliseCitation succeeds, or it named the
// wrong book.
describe('spellings the scanner used to lose', () => {
  it.each([
    ['as first John 4:8 says', '1 John 4:8'],
    ['FIRST JOHN 4:8 is clear', '1 John 4:8'],
    ['i John 3:4 teaches', '1 John 3:4'],
    ['as 1st John 4:8 says', '1 John 4:8'],
    ['read 2nd Timothy 3:16', '2 Timothy 3:16'],
    ['first Corinthians 13:4 says', '1 Corinthians 13:4'],
    ['second Timothy 3:16 says', '2 Timothy 3:16'],
    ['FIRST CORINTHIANS 13:4', '1 Corinthians 13:4'],
    ['SONG OF SOLOMON 2:1', 'Song of Solomon 2:1'],
    ['Song Of Solomon 2:1', 'Song of Solomon 2:1'],
    ['Song of Songs 2:1', 'Song of Solomon 2:1'],
    ['ii Timothy 3:16', '2 Timothy 3:16'],
    ['in the Gospel of John 3:16', 'John 3:16'],
    ['the Book of Proverbs 31:10', 'Proverbs 31:10'],
    ['As 1Co 13:4 teaches', '1 Corinthians 13:4'],
    ['See 1Jn 4:8 now', '1 John 4:8'],
    ['see psalm 46:10 there', 'Psalms 46:10'],
  ])('finds the citation in %j', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })
})

describe('a rejected candidate never hides a later citation', () => {
  it('finds both citations either side of a Day prefix', () => {
    expect(found('Day 1 Genesis 2:24, Day 2 Ephesians 5:25')).toEqual([
      'Genesis 2:24',
      'Ephesians 5:25',
    ])
  })

  it('finds the real citation after an unresolvable one', () => {
    expect(found('First Ephesians 5:25 then pray')).toEqual(['Ephesians 5:25'])
  })
})

describe('ranges and lists expand', () => {
  it('expands a verse range', () => {
    expect(found('Ephesians 5:22-24')).toEqual([
      'Ephesians 5:22',
      'Ephesians 5:23',
      'Ephesians 5:24',
    ])
  })

  it('expands a comma list', () => {
    expect(found('Ephesians 5:25, 33')).toEqual(['Ephesians 5:25', 'Ephesians 5:33'])
  })

  it('caps a runaway range at 50 verses', () => {
    expect(found('Psalm 119:1-176').length).toBe(50)
  })
})

describe('invents nothing from ordinary prose', () => {
  it.each([
    'The ratio is 3:5 in favor.',
    'for 5:25 minutes',
    'We met at 5:25 pm.',
    'It was 1 2:3 somehow',
  ])('finds nothing in %j', (text) => {
    expect(parseCitations(text)).toEqual([])
  })
})

describe('citation-shaped text that resolves to no book', () => {
  it('is reported as an unresolved hit, not silently dropped', () => {
    const hits = scanCitations('As Genesys 1:1 reminds us')
    expect(hits).toHaveLength(1)
    expect(hits[0].resolved).toBe(false)
    expect(hits[0].citations).toEqual([])
    expect(hits[0].raw).toBe('Genesys 1:1')
  })

  it('does not treat a lowercase short word as citation-shaped', () => {
    expect(scanCitations('the ratio is 3:5')).toEqual([])
    expect(scanCitations('at 5:25 pm')).toEqual([])
  })
})

describe('the scanner never accepts what normaliseCitation rejects', () => {
  it.each([
    ['As 1, Corinthians 13:4 says', '1, Corinthians 13:4'],
    ['As Song, of Solomon 2:1 says', 'Song, of Solomon 2:1'],
    ['As 1st, John 4:8 says', '1st, John 4:8'],
  ])('agrees on %j', (prose, direct) => {
    expect(normaliseCitation(direct)).toBeNull()
    expect(parseCitations(prose).map(formatCitation)).not.toContain(
      '1 Corinthians 13:4'
    )
  })

  it('still reads a normal multi-word book name', () => {
    expect(found('As Song of Solomon 2:1 says')).toEqual(['Song of Solomon 2:1'])
  })
})

describe('a number belonging to the prose is not a book ordinal', () => {
  it.each([
    ['See chapter 2 John 1:1 here', 'John 1:1'],
    ['Day 1 John 3:16 today', 'John 3:16'],
    ['In verse 2 John 1:1 he writes', 'John 1:1'],
  ])('reads %j as %s', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })

  // The digit still belongs to the book when dropping it names nothing.
  it.each([
    ['Point 1 Timothy 4:12 stands', '1 Timothy 4:12'],
    ['Step 2 Corinthians 5:17 next', '2 Corinthians 5:17'],
  ])('keeps the ordinal in %j', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })

  // An ordinary verb before the number is not an enumerator.
  it('still reads Read 1 John 4:8 as 1 John', () => {
    expect(found('Read 1 John 4:8 today')).toEqual(['1 John 4:8'])
  })
})

describe('positions', () => {
  // The sanitiser cuts by index, so the offsets have to be exact.
  it('reports offsets that slice back to the citation', () => {
    const text = 'Please read Ephesians 5:25 tonight.'
    const [hit] = scanCitations(text)
    expect(text.slice(hit.start, hit.end)).toBe('Ephesians 5:25')
  })

  it('includes a prefix in the span', () => {
    const text = 'Read the Gospel of John 3:16 today.'
    const [hit] = scanCitations(text)
    expect(text.slice(hit.start, hit.end)).toBe('the Gospel of John 3:16')
  })
})

describe('ordinal case does not change the book', () => {
  it.each([
    ['As 1st John 4:8 says', '1 John 4:8'],
    ['As 1St John 4:8 says', '1 John 4:8'],
    ['As 1ST John 4:8 says', '1 John 4:8'],
    ['Read 2nd Timothy 3:16', '2 Timothy 3:16'],
    ['Read 2ND Timothy 3:16', '2 Timothy 3:16'],
    ['See 3Rd John 1:2', '3 John 1:2'],
  ])('reads %j as %s', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })
})

describe('a time or a room number is not a citation', () => {
  // next_steps and practical_assignment are exactly where a weekday and a
  // time appear, and treating one as scripture deleted the whole action step.
  it.each([
    'Meet him Tuesday 7:30 to talk.',
    'Text him by Friday 5:00.',
    'Our session runs Thursday 6:45 pm.',
    'Call the Hotline 1:800 for help.',
  ])('finds nothing in %j', (text) => {
    expect(scanCitations(text)).toEqual([])
  })

  it('still flags a misspelt book that is genuinely citation-shaped', () => {
    const hits = scanCitations('As Genesys 1:1 reminds us')
    expect(hits).toHaveLength(1)
    expect(hits[0].resolved).toBe(false)
  })

  it('still reads the longest real chapter and verse', () => {
    expect(found('See Psalm 119:176 today')).toEqual(['Psalms 119:176'])
  })
})

describe('a chapter-to-chapter range does not over-expand', () => {
  // "13:4-13:7" used to read its tail as "through verse 13", because the
  // second 13 is a chapter number consumed as a verse before the :7 is seen.
  it('does not invent the verses between', () => {
    const got = found('1 Corinthians 13:4-13:7')
    expect(got).toContain('1 Corinthians 13:4')
    expect(got).not.toContain('1 Corinthians 13:13')
  })

  it('still expands an ordinary verse range', () => {
    expect(found('Ephesians 5:22-24')).toEqual([
      'Ephesians 5:22',
      'Ephesians 5:23',
      'Ephesians 5:24',
    ])
  })
})
