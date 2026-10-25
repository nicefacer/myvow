import crypto from 'crypto'
import { MYVOW_BAA_VERSIONS, type MyVowBaa } from '@/lib/baa-text'

/**
 * The sealed hash of every version, keyed by version number.
 *
 * A counterparty's signature points at the SHA-256 of what they agreed to, and
 * signBaa recomputes it and refuses if it has moved, so a sealed body must
 * never be edited in place -- revising means a new constant and a new seed row.
 * These literals are that enforcement: any byte change to a sealed body fails
 * the build, and the only correct way to make the build pass again is to add a
 * version.
 *
 * A map rather than one literal, so that adding a version to the registry
 * without pinning it fails loudly here instead of quietly skipping the only
 * assertion that seals it.
 */
const SEALED_HASHES: Record<number, string> = {
  // Re-sealed 2026-10-17: section 3 now names the emailed verification code as
  // the platform's second factor. Pre-launch, with no signature on record.
  1: '90403b28195232d647e3fe8319c18465f0affc8c41aac812cf45c2d0cd765543',
}

/**
 * A section of the body, whitespace collapsed.
 *
 * Clause assertions have to run against a slice, not the whole body: a phrase
 * that survives anywhere in a long contract is no evidence the clause that
 * needs it still says it. Collapsing whitespace means a re-wrap can neither
 * break a match nor fake one.
 *
 * The bounds are asserted before slicing. indexOf returns -1 for a heading that
 * has been renumbered or renamed, String.slice reads -1 as "one character from
 * the end", and the slice silently becomes almost the whole body -- turning
 * every clause assertion back into a whole-body assertion.
 */
function section(body: string, from: string, to: string): string {
  const start = body.indexOf(from)
  const end = body.indexOf(to)
  expect({ marker: from, found: start >= 0 }).toEqual({ marker: from, found: true })
  expect({ marker: to, found: end > start }).toEqual({ marker: to, found: true })
  return body.slice(start, end).replace(/\s+/g, ' ')
}

describe('the BAA version registry', () => {
  it('is not empty, so an empty registry cannot make every assertion below vacuous', () => {
    expect(MYVOW_BAA_VERSIONS.length).toBeGreaterThan(0)
  })

  it('numbers each version once', () => {
    const versions = MYVOW_BAA_VERSIONS.map((doc) => doc.version)
    expect([...new Set(versions)]).toEqual(versions)
  })

  /**
   * Adding a version without pinning its hash would leave that version sealed
   * by nothing -- editable in place, with signatures pointing at text the
   * repository no longer reproduces.
   */
  it('pins a sealed hash for every version', () => {
    const unpinned = MYVOW_BAA_VERSIONS.filter((doc) => !SEALED_HASHES[doc.version])
    expect(unpinned.map((doc) => doc.version)).toEqual([])
  })
})

describe.each(MYVOW_BAA_VERSIONS.map((doc) => [doc.version, doc] as [number, MyVowBaa]))(
  'MYVOW_BAA v%i',
  (version, doc) => {
    const body = doc.body
    const flat = body.replace(/\s+/g, ' ')

    it('has the exact body that was sealed', () => {
      const hash = crypto.createHash('sha256').update(body, 'utf8').digest('hex')
      expect(hash).toBe(SEALED_HASHES[version])
    })

    /**
     * Matched as headings in document order, not as substrings. 'Safeguards'
     * as a bare substring passes on incidental prose, which is no evidence the
     * clause exists.
     *
     * This is a structural check and nothing more: it says the nine sections
     * are present and in order, not that their contents satisfy 45 CFR
     * 164.504(e)(2). It passes with a required term missing from inside a
     * section it has confirmed the heading of. The per-section tests below are
     * what assert contents, and they are not exhaustive of the regulation
     * either -- the full clause-by-clause comparison is counsel's.
     */
    it('carries all nine numbered sections, as headings in document order', () => {
      const headings = [
        /^## 1\. Definitions$/m,
        /^## 2\. Permitted uses and disclosures, and minimum necessary$/m,
        /^## 3\. Safeguards$/m,
        /^## 4\. Reporting$/m,
        /^## 5\. Subcontractors$/m,
        /^## 6\. Access, amendment and accounting$/m,
        /^## 7\. Availability of records to the Secretary$/m,
        /^## 8\. Term and termination$/m,
        /^## 9\. Signature by click-through$/m,
      ]
      const found = headings.map((heading) => ({
        heading: String(heading),
        index: body.search(heading),
      }))
      expect(found.filter((h) => h.index < 0)).toEqual([])

      const indexes = found.map((h) => h.index)
      expect(indexes).toEqual([...indexes].sort((a, b) => a - b))
    })

    /**
     * Which party is which is the one thing a revision cannot get wrong
     * quietly. Every stored signature describes an obligation running from the
     * counterparty to MyVow; a version that flipped the roles would leave the
     * whole ledger asserting the opposite of what was agreed, with no hash
     * change to show for it because the hash would be of the flipped text.
     */
    it('names MyVow the covered entity and the signer the business associate', () => {
      expect(flat).toContain('**MyVow** ("Covered Entity")')
      expect(flat).toContain('the individual or organisation accepting it ("Business Associate")')
      expect(flat).not.toMatch(/MyVow[^.]{0,40}\("Business Associate"\)/)
    })

    it('defines the terms the rest of the agreement turns on', () => {
      const definitions = section(body, '## 1.', '## 2.')
      for (const term of [
        'Protected Health Information',
        'Covered Entity',
        'Business Associate',
        'Breach',
        'Security Incident',
        'Subcontractor',
      ]) {
        expect(definitions).toContain(term)
      }
      // Pinned to the regulation rather than paraphrased, so a later edit
      // cannot narrow what counts as a breach without changing a citation.
      expect(definitions).toContain('164.402')
      expect(definitions).toContain('164.304')
    })

    /** 45 CFR 164.502(b): the standard that limits every permitted use above it. */
    it('binds each permitted use to the minimum necessary standard', () => {
      const permitted = section(body, '## 2.', '## 3.')
      expect(permitted).toContain('Minimum necessary')
      expect(permitted).toContain('164.502(b)')
      expect(permitted).toContain('minimum amount of PHI reasonably necessary')
      // The negative limb of 164.504(e)(2)(i): a business associate may not do
      // with PHI what the covered entity itself could not.
      expect(permitted).toMatch(/may not.{0,200}violate Subpart E/)
    })

    /**
     * Encryption is what makes PHI "secured" for breach-notification purposes,
     * so naming both states is the difference between an incident that must be
     * notified and one that need not be.
     */
    it('requires administrative, physical and technical safeguards, and names encryption in both states', () => {
      const safeguards = section(body, '## 3.', '## 4.')
      expect(safeguards).toContain('administrative, physical and technical')
      expect(safeguards).toContain('Encryption in transit')
      expect(safeguards).toContain('Encryption at rest')
      expect(safeguards).toContain('Subpart C of 45 CFR Part 164')
    })

    /**
     * Covered Entity's own notification clock runs from the same date of
     * discovery, so a reporting window that softened here would be a deadline
     * MyVow could not meet. All three reportable events are asserted: an edit
     * that dropped security incidents or impermissible disclosures and kept
     * only breaches would still read plausibly.
     */
    it('requires every reportable event at a named address within five business days', () => {
      const reporting = section(body, '## 4.', '## 5.')
      expect(reporting).toContain('use or disclosure of PHI not permitted')
      expect(reporting).toContain('Security Incident')
      expect(reporting).toContain('Breach')
      expect(reporting).toContain('privacy@myvow.online')
      expect(reporting).toContain('Within five (5) business days of discovery')
      expect(reporting).toContain('mitigate')
      expect(reporting).toContain('immediate, assertive mitigative actions')
    })

    /**
     * Five business days is the user's decision. A 24-hour window was pasted in
     * once without it; a shorter deadline is not "safer" here, it is a term an
     * individual clinician would breach on a long weekend. Asserted across the
     * whole body so it cannot reappear in another section either.
     */
    it('carries no reporting window other than five business days', () => {
      expect(flat).not.toMatch(/twenty-four|24\)? hours/i)
    })

    /**
     * The signer is an individual therapist or a church office. Controls only a
     * platform operator can run -- database encryption schemes, TLS versions,
     * enforced MFA on every entry, immutable audit logs -- would put that signer
     * in breach from the day they sign if written as their obligations. They
     * belong in the paragraph that describes MyVow's platform, and nowhere in
     * the signer's list.
     */
    it("keeps the signer's safeguards to what an individual clinician can meet", () => {
      const safeguards = section(body, '## 3.', '## 4.')
      const signerList = section(body, '## 3.', "**What MyVow's platform does.**")
      expect(signerList).not.toMatch(/TLS 1\.3|AES-256|immutable|mandatory multi-factor|all portal entries/i)
      expect(signerList).toContain('multi-factor authentication wherever the system offers it')
      expect(signerList).toContain('Workforce')

      const platform = section(body, "**What MyVow's platform does.**", '## 4.')
      expect(platform).toContain('controls MyVow operates, not Business Associate')
      expect(platform).toContain('envelope encryption')
      expect(platform).toContain('Business Associate is not required to operate these controls')
      expect(platform).toContain('do not relieve Business Associate')
      expect(safeguards).toContain(platform)
    })

    /**
     * "Row-level AES-256" is a phrase this team has documented as a category
     * error (infra/keyvault/README.md). The platform encrypts with a DEK under a
     * KEK; describing it any other way in a signed contract is a misstatement.
     */
    it('does not describe platform encryption as row-level AES-256', () => {
      expect(flat).not.toMatch(/row-level/i)
    })

    it('keeps the Recitals ahead of the numbered sections', () => {
      const recitals = section(body, '## Recitals', '## 1.')
      expect(recitals).toContain('WHEREAS, Business Associate wishes to utilize')
      expect(recitals).toContain('on behalf of Covered Entity')
    })

    /** 45 CFR 164.502(e)(1)(ii): the terms have to reach whoever the work is handed to. */
    it('flows the same terms down to subcontractors in writing', () => {
      const subcontractors = section(body, '## 5.', '## 6.')
      expect(subcontractors).toContain('in writing')
      expect(subcontractors).toContain('at least as protective')
      expect(subcontractors).toContain('164.502(e)(1)(ii)')
      expect(subcontractors).toContain('remains responsible')
    })

    /** 45 CFR 164.524, 164.526 and 164.528 -- individual rights are useless if the holder of the records will not cooperate. */
    it('commits to the individual rights clauses with a deadline attached', () => {
      const rights = section(body, '## 6.', '## 7.')
      expect(rights).toContain('164.524')
      expect(rights).toContain('164.526')
      expect(rights).toContain('164.528')
      expect(rights).toContain('ten (10) business days')
    })

    /** 45 CFR 164.504(e)(2)(ii)(I). */
    it('makes records available to the Secretary', () => {
      const records = section(body, '## 7.', '## 8.')
      expect(records).toContain('Secretary')
      expect(records).toContain('164.504(e)(2)(ii)(I)')
      expect(records).toContain('internal practices, books and records')
    })

    /**
     * The two halves that get forgotten: what happens to PHI when the
     * relationship ends, and that the duties do not end with it. A clinician
     * under a state retention period cannot destroy records, which is exactly
     * the case 164.504(e)(2)(ii)(J) writes an escape for -- and exactly the
     * case where protections have to keep running.
     */
    it('says what happens to PHI on termination and that the duties survive', () => {
      const termination = section(body, '## 8.', '## 9.')
      expect(termination).toContain('return')
      expect(termination).toContain('destroy or anonymize')
      expect(termination).toContain('infeasible')
      expect(termination).toContain('extend the protections of this Agreement')
      expect(termination).toContain('Survival')
      expect(termination).toContain('164.530(j)')
    })

    /**
     * The clause that makes the ledger a signature rather than a log entry. If
     * the text stopped saying that the recorded timestamp, hash, name and
     * title are the signature, the rows signBaa writes would be evidence of
     * nothing in particular.
     */
    it('states that the recorded timestamp, hash, name and title are the signature', () => {
      const signature = section(body, '## 9.', '**Effective ')
      expect(signature).toContain('click-through')
      expect(signature).toContain('timestamp')
      expect(signature).toContain('SHA-256')
      expect(signature).toContain('constitute the signature')
      expect(signature).toContain('authorised to bind')
      expect(signature).toMatch(/name.{0,40}title.{0,40}email address/)
    })

    /**
     * The date the body prints and the date the row is served from must be the
     * same date. effectiveFrom gates whether activeDisclosureFor will serve the
     * agreement at all, so a disagreement between them is drift inside an
     * artifact whose value is being tamper-evident. The version number is
     * checked the same way, because a version copied from its predecessor keeps
     * the old one's printed "Version N." line while seeding under a new number.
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

    it('is plain ASCII, because non-ASCII is transliterated in this repo', () => {
      expect([...body].filter((c) => c.codePointAt(0)! > 127)).toEqual([])
      // Template literals normalise CRLF to LF, so the sealed hash above does
      // not depend on the line endings this repository is checked out with.
      expect(body).not.toMatch(/\r/)
    })
  }
)
