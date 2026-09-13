import crypto from 'crypto'
import { CLINICAL_NPP_V1 } from '@/lib/npp-text'

const body = CLINICAL_NPP_V1.body

/**
 * Section 1, whitespace collapsed.
 *
 * The scope assertions have to run against this slice, not the whole body. An
 * earlier version asserted 'licensed clinical therapist' against the full text;
 * section 1 wraps that phrase across a line break, so the only thing satisfying
 * the assertion was a sentence in the closing section. Section 1 could have been
 * gutted with the suite still green, and narrowing the closing sentence turned it
 * red -- a test that defended the widest line in the notice. Collapsing
 * whitespace means a re-wrap can neither break a match nor fake one.
 */
const sectionOne = body.slice(body.indexOf('## 1.'), body.indexOf('## 2.')).replace(/\s+/g, ' ')

/** The exclusion list itself, so "does not cover X" cannot be satisfied by prose elsewhere. */
const exclusions = sectionOne.slice(sectionOne.indexOf('does not cover'))

describe('CLINICAL_NPP_V1', () => {
  /**
   * A member's acknowledgement points at the SHA-256 of what they read, so a
   * sealed body must never be edited in place -- revising means a v2 constant
   * and a new seed row. That rule had no enforcement anywhere in the repo. This
   * literal is that enforcement: any byte change here fails the build, and the
   * only correct way to make the test pass again is to add a v2.
   */
  it('has the exact body that was sealed', () => {
    const hash = crypto.createHash('sha256').update(body, 'utf8').digest('hex')
    expect(hash).toBe('63106aa9e8695df5069f86f1f1a3eef1c28cb391897fb7c23494382f7685b88b')
  })

  it('scopes itself to the clinical lane in section 1', () => {
    expect(sectionOne).toContain('licensed clinical therapist')
    expect(sectionOne).toContain('does not cover')
  })

  /**
   * Every surface outside the covered-entity relationship has to be named.
   * Dropping one from this list would leave a reader to assume HIPAA covers it,
   * and would invite the platform-wide reading that pulls surfaces with no BAA
   * chain and no minimum-necessary controls into HIPAA.
   */
  it('names every surface the notice does not cover', () => {
    for (const surface of [
      'ChatRestore',
      'pastoral coaching',
      'courses',
      'community',
      'marketplace',
      'outside a clinical session',
    ]) {
      expect(exclusions).toContain(surface)
    }
    expect(exclusions).toContain('not protected health information')
  })

  it('never claims to cover everything a member does on MyVow', () => {
    expect(body).not.toMatch(/(all|any) (of )?your (information|data|records) on MyVow/i)
  })

  /**
   * Matched as headings in document order, not as substrings. 'Payment' as a
   * bare substring passes on incidental prose, which is no evidence the section
   * exists.
   */
  it('carries the uses and disclosures a notice must state, as sections in order', () => {
    const headings = [
      /^## 1\. What this notice covers$/m,
      /^## 2\. Treatment$/m,
      /^## 3\. Payment$/m,
      /^## 4\. Health Care Operations$/m,
      /^## 5\. Required by Law$/m,
      /^## 6\. Your Rights$/m,
      /^## 7\. Complaints$/m,
      /^## 8\. Our duties, and changes to this notice$/m,
      /^## 9\. Effective date$/m,
    ]
    const found = headings.map((heading) => ({ heading: String(heading), index: body.search(heading) }))
    expect(found.filter((h) => h.index < 0)).toEqual([])

    const indexes = found.map((h) => h.index)
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b))
  })

  /**
   * The date the body prints and the date the row is served from must be the
   * same date. effectiveFrom gates whether activeDisclosureFor will serve the
   * document at all, so a disagreement between them is drift inside an artifact
   * whose value is being tamper-evident.
   */
  it('prints the same effective date it carries for the database', () => {
    const printed = CLINICAL_NPP_V1.effectiveFrom.toLocaleDateString('en-US', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })
    expect(body).toContain(`**Effective ${printed}.**`)
  })

  it('tells the reader the limits on the right of access', () => {
    const rights = body.slice(body.indexOf('## 6.'), body.indexOf('## 7.')).replace(/\s+/g, ' ')
    expect(rights).toContain('Psychotherapy notes are not part of this right')
  })

  /** 45 CFR 164.520(b)(1)(v)(A)-(B). Absent from the first draft. */
  it('states the legal duty to protect PHI and to give this notice', () => {
    expect(body.replace(/\s+/g, ' ')).toContain(
      'We are **required by law** to protect the privacy of your protected health information, to give you this notice of our legal duties and our privacy practices for that information'
    )
  })

  it('states a contact route for complaints', () => {
    expect(body).toContain('privacy@myvow')
  })

  it('is plain ASCII, because non-ASCII is transliterated in this repo', () => {
    expect([...body].filter((c) => c.codePointAt(0)! > 127)).toEqual([])
    // Template literals normalise CRLF to LF, so the sealed hash above does not
    // depend on the line endings this repository is checked out with.
    expect(body).not.toMatch(/\r/)
  })
})
