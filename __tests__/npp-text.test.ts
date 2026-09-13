import crypto from 'crypto'
import { CLINICAL_NPP_VERSIONS, type ClinicalNpp } from '@/lib/npp-text'

/**
 * The sealed hash of every version, keyed by version number.
 *
 * A member's acknowledgement points at the SHA-256 of what they read, so a
 * sealed body must never be edited in place -- revising means a new constant
 * and a new seed row. These literals are that enforcement: any byte change to a
 * sealed body fails the build, and the only correct way to make the build pass
 * again is to add a version.
 *
 * A map rather than one literal, so that adding a version to the registry
 * without pinning it fails loudly here instead of quietly skipping the only
 * assertion that seals it.
 */
const SEALED_HASHES: Record<number, string> = {
  1: '8bd75f630dd85555d1045c69ab9c8cf23e6e92d87fc7af10eb4143aadb1e5472',
}

/**
 * A section of the body, whitespace collapsed.
 *
 * The scope assertions have to run against a slice, not the whole body. An
 * earlier version asserted 'licensed clinical therapist' against the full text;
 * section 1 wraps that phrase across a line break, so the only thing satisfying
 * the assertion was a sentence in the closing section. Section 1 could have been
 * gutted with the suite still green, and narrowing the closing sentence turned it
 * red -- a test that defended the widest line in the notice. Collapsing
 * whitespace means a re-wrap can neither break a match nor fake one.
 *
 * The bounds are asserted before slicing. indexOf returns -1 for a heading that
 * has been renumbered or renamed, String.slice reads -1 as "one character from
 * the end", and the slice silently becomes almost the whole body -- which turns
 * every scope assertion back into a whole-body assertion, the exact bug these
 * slices were introduced to fix.
 */
function section(body: string, from: string, to: string): string {
  const start = body.indexOf(from)
  const end = body.indexOf(to)
  expect({ marker: from, found: start >= 0 }).toEqual({ marker: from, found: true })
  expect({ marker: to, found: end > start }).toEqual({ marker: to, found: true })
  return body.slice(start, end).replace(/\s+/g, ' ')
}

/**
 * The bullet list of excluded surfaces, and only that.
 *
 * Not the rest of section 1: the section goes on to name ChatRestore, pastoral
 * coaching and community again in prose, so a surface deleted from the list
 * would still satisfy a "contains X" assertion made against the whole section.
 * The list is what a reader scans, so the list is what gets asserted.
 */
function exclusionList(body: string): string {
  const sectionOneRaw = body.slice(body.indexOf('## 1.'), body.indexOf('## 2.'))
  const start = sectionOneRaw.indexOf('\n- ')
  const end = sectionOneRaw.indexOf('\n\n', start)
  expect({ bulletList: 'start', found: start >= 0 }).toEqual({ bulletList: 'start', found: true })
  expect({ bulletList: 'end', found: end > start }).toEqual({ bulletList: 'end', found: true })
  return sectionOneRaw.slice(start, end).replace(/\s+/g, ' ')
}

describe('the NPP version registry', () => {
  it('is not empty, so an empty registry cannot make every assertion below vacuous', () => {
    expect(CLINICAL_NPP_VERSIONS.length).toBeGreaterThan(0)
  })

  it('numbers each version once', () => {
    const versions = CLINICAL_NPP_VERSIONS.map((doc) => doc.version)
    expect([...new Set(versions)]).toEqual(versions)
  })

  /**
   * Adding a version without pinning its hash would leave that version sealed by
   * nothing -- editable in place, with acknowledgements pointing at text the
   * repository no longer reproduces.
   */
  it('pins a sealed hash for every version', () => {
    const unpinned = CLINICAL_NPP_VERSIONS.filter((doc) => !SEALED_HASHES[doc.version])
    expect(unpinned.map((doc) => doc.version)).toEqual([])
  })
})

describe.each(CLINICAL_NPP_VERSIONS.map((doc) => [doc.version, doc] as [number, ClinicalNpp]))(
  'CLINICAL_NPP v%i',
  (version, doc) => {
    const body = doc.body

    it('has the exact body that was sealed', () => {
      const hash = crypto.createHash('sha256').update(body, 'utf8').digest('hex')
      expect(hash).toBe(SEALED_HASHES[version])
    })

    /** 45 CFR 164.520(b)(1)(i) prescribes this sentence verbatim and prominently displayed. */
    it('carries the header statement the regulation prescribes, word for word', () => {
      expect(body.replace(/\s+/g, ' ')).toContain(
        'THIS NOTICE DESCRIBES HOW MEDICAL INFORMATION ABOUT YOU MAY BE USED AND DISCLOSED AND HOW YOU CAN GET ACCESS TO THIS INFORMATION. PLEASE REVIEW IT CAREFULLY.'
      )
    })

    it('scopes itself to the clinical lane in section 1', () => {
      const sectionOne = section(body, '## 1.', '## 2.')
      expect(sectionOne).toContain('licensed clinical therapist')
      expect(sectionOne).toContain('does not cover')
      expect(sectionOne).toContain('not protected health information')
    })

    /**
     * Every surface outside the covered-entity relationship has to be named.
     * Dropping one from this list would leave a reader to assume HIPAA covers it,
     * and would invite the platform-wide reading that pulls surfaces with no BAA
     * chain and no minimum-necessary controls into HIPAA.
     */
    it('names every surface the notice does not cover', () => {
      const exclusions = exclusionList(body)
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
    })

    /**
     * Section 8 commits MyVow to follow the terms of the notice in force, so any
     * promise this notice makes about non-clinical surfaces becomes a binding
     * term of a document members acknowledge by hash. A later decision about how
     * course or community content is handled would then be a breach of the
     * acknowledged notice. Those promises belong in the Privacy Policy, which
     * section 1 points at instead.
     */
    it('leaves promises about non-clinical surfaces to the Privacy Policy', () => {
      const sectionOne = section(body, '## 1.', '## 2.')
      expect(sectionOne).toContain('Privacy Policy')
      expect(sectionOne).not.toMatch(/do not sell it|share it for advertising|use it to train/i)
    })

    /**
     * Widening is the failure this whole document guards against, and it does not
     * arrive in one phrasing. Two checks, because neither catches the other's
     * case.
     *
     * The literal patterns catch a widened claim that still says the word
     * "clinical" somewhere in the sentence -- including the first draft's closing
     * line, which is the single most likely thing for a later edit to restore.
     *
     * The sentence scan catches phrasings nobody thought to blacklist: every
     * sentence stating what the notice reaches must name the clinical limit in
     * that same sentence.
     */
    it('never widens beyond the clinical lane', () => {
      const flat = body.replace(/\s+/g, ' ')
      for (const widening of [
        /(all|any) (of )?your (information|data|records) on MyVow/i,
        /how MyVow handles your (information|data)/i,
        /applies to (all )?MyVow and to the licensed clinical therapists/i,
        /applies to all MyVow/i,
        /all MyVow services/i,
        /covers (everything|all of MyVow|the whole platform)/i,
        /platform-wide/i,
        /across the (whole|entire) platform/i,
      ]) {
        expect({ widening: String(widening), matched: widening.test(flat) }).toEqual({
          widening: String(widening),
          matched: false,
        })
      }

      // The prescribed header sentence says "describes", not "applies"/"covers",
      // so it is outside this scan by construction -- it is regulator-fixed
      // wording that cannot carry a scope clause, and the sentence beneath it
      // carries the scope instead.
      const claims = flat
        .split(/(?<=\.)\s+/)
        .filter((sentence) => /\b(this notice|it) (applies|covers)\b/i.test(sentence))
      expect(claims.length).toBeGreaterThan(0)
      for (const claim of claims) {
        expect({ claim, scoped: /clinical/i.test(claim) }).toEqual({ claim, scoped: true })
      }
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
     * whose value is being tamper-evident. The version number is checked the same
     * way, because a version copied from its predecessor keeps the old one's
     * printed "Version N." line while seeding under a new number.
     */
    it('prints the same effective date and version it carries for the database', () => {
      const printed = doc.effectiveFrom.toLocaleDateString('en-US', {
        timeZone: 'UTC',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
      expect(body).toContain(`**Effective ${printed}.**`)
      expect(body).toContain(`Version ${version}.`)
    })

    it('tells the reader the limits on the right of access', () => {
      const rights = section(body, '## 6.', '## 7.')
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
  }
)
