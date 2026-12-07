/**
 * The prompt block for contributed library passages.
 *
 * The wording is the product here, not decoration. Two claims it must never
 * make and one it must always make:
 *
 *   - it must NOT say or imply the material is the member's own church's,
 *     because it is not: it came from another congregation, a university
 *     library or somebody's family archive;
 *   - it must NOT present the teaching as MyVow's own voice;
 *   - it MUST instruct the exact stored credit line, because that wording is
 *     what the contributor agreed to and what their attribution report shows
 *     them. A paraphrased credit makes the report disagree with what a reader
 *     saw.
 */
import {
  buildKnowledgeGrounding,
  MAX_GROUNDED_PASSAGES,
} from '@/lib/knowledge/grounding'
import type { KnowledgeHit } from '@/lib/knowledge/search'

/**
 * The block with its line wrapping collapsed.
 *
 * The block is hand-wrapped for readability in the prompt, so an instruction
 * can straddle a newline. Asserting against the collapsed text checks what the
 * model reads rather than where the lines happen to break, and survives a
 * re-wrap that changes nothing about the meaning.
 */
function flat(block: string | null): string {
  return (block ?? '').replace(/\s+/g, ' ')
}

function hit(overrides: Partial<KnowledgeHit> = {}): KnowledgeHit {
  return {
    resourceId: 'r1',
    chunkId: 'c1',
    denominationId: 'd1',
    title: 'The Cost of Discipleship',
    attributedAs: 'Marshall Keeble, 1953, courtesy of Central Church of Christ',
    contributorId: 'k1',
    contributorName: 'Central Church of Christ',
    resourceType: 'SERMON',
    issuedOn: null,
    ordinal: 0,
    content: 'The covenant of marriage is a promise made before God.',
    similarity: 0.9,
    fullTextAllowed: false,
    ...overrides,
  }
}

describe('buildKnowledgeGrounding', () => {
  it('returns null with nothing retrieved, so the prompt carries no empty block', () => {
    expect(buildKnowledgeGrounding([])).toBeNull()
  })

  it('includes the title, the credit line and the passage', () => {
    const block = buildKnowledgeGrounding([hit()]) as string
    expect(block).toContain('The Cost of Discipleship')
    expect(block).toContain('Marshall Keeble, 1953, courtesy of Central Church of Christ')
    expect(block).toContain('The covenant of marriage is a promise made before God.')
  })

  // The claim that would be false. The sermon block says "this member's OWN
  // church's preaching" and may; this one may not.
  it("REGRESSION: never calls the material the member's own church", () => {
    const block = flat(buildKnowledgeGrounding([hit()]))
    expect(block).toMatch(/NOT from this member's own/i)
    expect(block).not.toMatch(/this member's OWN church's preaching/)
  })

  it('REGRESSION: instructs the credit line to be used word for word', () => {
    const block = flat(buildKnowledgeGrounding([hit()]))
    expect(block).toMatch(/word for word/i)
    expect(block).toMatch(/do not shorten, paraphrase or re-order/i)
  })

  it('REGRESSION: forbids presenting the teaching as our own or unattributed', () => {
    const block = flat(buildKnowledgeGrounding([hit()]))
    expect(block).toMatch(/never present this teaching as your own words/i)
    expect(block).toMatch(/unattributed/i)
  })

  // Same rule as the sermon block, and for the same reason: the verifier
  // judges a quotation sharing a sentence with a citation as that verse.
  it('REGRESSION: keeps quotations out of sentences with a Bible reference', () => {
    const block = flat(buildKnowledgeGrounding([hit()]))
    expect(block).toMatch(/sentence of their own/i)
    expect(block).toMatch(/no\s+Bible reference/i)
  })

  it('says it is pastoral teaching and not clinical guidance', () => {
    const block = flat(buildKnowledgeGrounding([hit()]))
    expect(block).toMatch(/pastoral teaching from the wider fellowship/i)
    expect(block).toMatch(/not clinical guidance/i)
  })

  it('tells the model to ignore everything irrelevant', () => {
    const block = flat(buildKnowledgeGrounding([hit()]))
    expect(block).toMatch(/ignore all of it/i)
    expect(block).toMatch(/never force a citation/i)
  })

  // The library is additive; the member's own congregation's preaching is the
  // more relevant material and is grounded separately.
  it('REGRESSION: caps how many passages reach one prompt', () => {
    const many = Array.from({ length: MAX_GROUNDED_PASSAGES + 6 }, (_, i) =>
      hit({ chunkId: `c${i}`, title: `Title ${i}`, content: `Passage number ${i} body text.` })
    )
    const block = buildKnowledgeGrounding(many) as string
    for (let i = 0; i < MAX_GROUNDED_PASSAGES; i += 1) {
      expect(block).toContain(`Title ${i}`)
    }
    expect(block).not.toContain(`Title ${MAX_GROUNDED_PASSAGES}`)
  })

  it('names the library when one is in reach', () => {
    const block = buildKnowledgeGrounding([hit()], {
      libraryName: 'Churches of Christ',
    }) as string
    expect(block).toContain('the Churches of Christ library')
  })

  // With two libraries in reach, naming either would misdescribe half the
  // passages.
  it('REGRESSION: names no library when none was given', () => {
    const block = buildKnowledgeGrounding([hit()]) as string
    expect(block).toContain('a fellowship library')
  })
})
