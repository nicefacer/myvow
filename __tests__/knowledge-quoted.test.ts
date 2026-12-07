/**
 * Whether an answer actually used a retrieved passage.
 *
 * This is the test file behind a promise rather than a feature. A
 * contributor's report says "your material was used N times". If N counted
 * everything that reached a prompt it would be a lie in the contributor's
 * favour, because the grounding block tells the model to ignore what is
 * irrelevant and most turns it does.
 *
 * The property these pin is the DIRECTION of the error: under-count, never
 * over-count. A librarian who sees fewer uses than really happened is
 * disappointed; one who sees more has been told something false about how
 * their father's preaching is being handled.
 */
import {
  normalise,
  QUOTE_SHINGLE_WORDS,
  usedPassages,
  wasUsed,
  type QuotablePassage,
} from '@/lib/knowledge/quoted'

const PASSAGE: QuotablePassage = {
  content:
    'The covenant of marriage is not a contract between two people only, but a promise made before God and before the congregation that witnessed it.',
  attributedAs: 'Marshall Keeble, 1953, courtesy of Central Church of Christ',
}

describe('normalise', () => {
  it('folds case, punctuation and whitespace', () => {
    expect(normalise('  The COVENANT, of marriage -- is!  ')).toBe('the covenant of marriage is')
  })

  it('survives text with nothing in it', () => {
    expect(normalise('   ')).toBe('')
    expect(normalise('!!!')).toBe('')
  })
})

describe('wasUsed', () => {
  it('counts an answer carrying the credit line', () => {
    const answer =
      'Something worth hearing here: as Marshall Keeble, 1953, courtesy of Central Church of Christ put it, marriage is a promise.'
    expect(wasUsed(answer, PASSAGE)).toBe(true)
  })

  it('counts an answer quoting a run of the passage verbatim', () => {
    const answer =
      'One preacher said it this way: "the covenant of marriage is not a contract between two people only".'
    expect(wasUsed(answer, PASSAGE)).toBe(true)
  })

  it('counts a quotation whose punctuation and case differ', () => {
    const answer =
      'THE COVENANT OF MARRIAGE IS NOT A CONTRACT -- between two people only!'
    expect(wasUsed(answer, PASSAGE)).toBe(true)
  })

  // The whole point. A passage that reached the prompt and was ignored must
  // not appear on anybody's attribution report.
  it('REGRESSION: does not count a passage the answer ignored', () => {
    const answer =
      'That sounds painful, and you are not the first to feel it. Have you been able to tell him how it landed?'
    expect(wasUsed(answer, PASSAGE)).toBe(false)
  })

  // Ordinary pastoral phrasing must not match by coincidence, or every turn
  // would credit somebody who was not quoted.
  it('REGRESSION: does not count an incidental short overlap', () => {
    for (const answer of [
      'Marriage is a covenant.',
      'The covenant of marriage matters here.',
      'This is not a contract.',
      'God and the congregation both matter in this.',
    ]) {
      expect(wasUsed(answer, PASSAGE)).toBe(false)
    }
  })

  // A half-printed credit line is not the credit the contributor agreed to,
  // so counting it would record an attribution that did not happen as meant.
  it('REGRESSION: does not count a partial credit line', () => {
    expect(wasUsed('As Marshall Keeble once said, marriage is a promise.', PASSAGE)).toBe(false)
  })

  it('needs the shingle length before a quotation counts', () => {
    const words = normalise(PASSAGE.content).split(' ')
    const justUnder = words.slice(0, QUOTE_SHINGLE_WORDS - 1).join(' ')
    const justEnough = words.slice(0, QUOTE_SHINGLE_WORDS).join(' ')
    expect(wasUsed(justUnder, PASSAGE)).toBe(false)
    expect(wasUsed(justEnough, PASSAGE)).toBe(true)
  })

  // A passage shorter than the shingle is held to a stricter standard, not a
  // looser one: the whole of it has to appear, rather than any eight words of
  // it. It still counts when those words sit inside a longer sentence, which
  // is what quoting a short line looks like.
  it('requires a short passage in full', () => {
    const short: QuotablePassage = { content: 'Love bears all.', attributedAs: 'A Preacher' }
    expect(wasUsed('He said: love bears all.', short)).toBe(true)
    expect(wasUsed('Love bears all things, he said.', short)).toBe(true)
    // Part of it is not it.
    expect(wasUsed('Love bears much, he said.', short)).toBe(false)
    expect(wasUsed('All love bears something.', short)).toBe(false)
  })

  it('counts nothing against an empty answer', () => {
    expect(wasUsed('', PASSAGE)).toBe(false)
    expect(wasUsed('   ', PASSAGE)).toBe(false)
  })

  // The answer path hands this the whole persisted turn as JSON, so a
  // quotation must be found wherever in the object it landed.
  it('finds a quotation anywhere in a serialised turn object', () => {
    const turn = JSON.stringify({
      acknowledgement: 'That is hard.',
      scripture: { reference: 'Ephesians 5:25', body: 'Husbands, love your wives' },
      teaching:
        'As it was put: the covenant of marriage is not a contract between two people only.',
    })
    expect(wasUsed(turn, PASSAGE)).toBe(true)
  })
})

describe('usedPassages', () => {
  const other: QuotablePassage = {
    content: 'Benevolence is the work of the whole congregation and not of one treasurer alone.',
    attributedAs: 'A. Librarian, courtesy of the college archive',
  }

  it('returns only the passages with evidence, in the order given', () => {
    const answer = 'He said the covenant of marriage is not a contract between two people only.'
    expect(usedPassages(answer, [other, PASSAGE])).toEqual([PASSAGE])
  })

  it('returns nothing when the answer used none of them', () => {
    expect(usedPassages('How did that feel?', [PASSAGE, other])).toEqual([])
  })

  it('returns nothing for an empty answer or no hits', () => {
    expect(usedPassages('', [PASSAGE])).toEqual([])
    expect(usedPassages('anything', [])).toEqual([])
  })
})
