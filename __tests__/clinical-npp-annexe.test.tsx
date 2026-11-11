/**
 * The Notice of Privacy Practices, now served as section 16 of the Privacy
 * Policy instead of as its own page at /npp.
 *
 * This file is the old npp-page suite, moved with the notice. Every guarantee
 * it protected still has to hold, because the defect it was written against is
 * unchanged by the move: there must be exactly ONE notice, the sealed
 * clinical-only document in the ledger, and nothing hand-written may stand in
 * for it. Folding it into a general privacy policy made that MORE fragile, not
 * less, so the suite grew two new concerns:
 *
 * - the annexe must carry the sealed row's own effective date, while the page
 *   keeps its own "Last updated" for the hand-written sections, and a reader
 *   must be told which is which;
 * - the annexe must say it covers the clinical lane only, because the whole
 *   hazard of putting a HIPAA notice inside a general policy is a reader
 *   concluding HIPAA governs their journal and their ChatRestore conversations.
 */
import { render, screen } from '@testing-library/react'
import { readFileSync } from 'fs'
import path from 'path'

// react-markdown v10 is ESM-only and wedges Jest (see disclosure-gate.test).
// A passthrough keeps the text asserted on exactly what the ledger returned.
jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <div>{children}</div>,
}))
jest.mock('@/lib/consent', () => ({ activeDisclosureFor: jest.fn() }))

import { activeDisclosureFor } from '@/lib/consent'
import { CLINICAL_NPP_V1 } from '@/lib/npp-text'
import PrivacyPolicyPage, { metadata } from '@/app/(main)/privacy/page'

const lookup = activeDisclosureFor as jest.Mock
const PAGE_SOURCE = path.join(process.cwd(), 'src', 'app', '(main)', 'privacy', 'page.tsx')
const source = readFileSync(PAGE_SOURCE, 'utf8')

/** Phrases from the retired hand-written notice that must never return. */
const FORBIDDEN = [/zero-sharing/i, /spiritual counseling/i, /Imperial/i]

/** A body no source file contains: if it appears, it came from the lookup. */
const SENTINEL = 'Ledger body sentinel 7f3a -- only the database says this.'

const sealedRow = {
  bodyMarkdown: CLINICAL_NPP_V1.body,
  version: CLINICAL_NPP_V1.version,
  effectiveFrom: CLINICAL_NPP_V1.effectiveFrom,
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => (console.error as jest.Mock).mockRestore())

async function renderPage() {
  render(await PrivacyPolicyPage())
}

describe('the annexe with a sealed notice in the ledger', () => {
  it('asks the ledger for the clinical notice, not the engagement disclosure', async () => {
    lookup.mockResolvedValue({ ...sealedRow, bodyMarkdown: SENTINEL })
    await renderPage()
    expect(lookup).toHaveBeenCalledWith('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')
  })

  it('renders the body the ledger returned', async () => {
    lookup.mockResolvedValue({
      bodyMarkdown: SENTINEL,
      version: 4,
      effectiveFrom: new Date('2027-02-01T00:00:00Z'),
    })
    await renderPage()
    expect(screen.getByTestId('npp-body')).toHaveTextContent(SENTINEL)
  })

  // The date must be the sealed row's own, never a literal in the page. Two
  // different rows, two different dates.
  it('prints the effective date and version of the row it rendered', async () => {
    lookup.mockResolvedValue({
      bodyMarkdown: SENTINEL,
      version: 4,
      effectiveFrom: new Date('2027-02-01T00:00:00Z'),
    })
    await renderPage()
    expect(screen.getByText(/Effective February 1, 2027/)).toBeInTheDocument()
    expect(screen.getByText(/Version 4/)).toBeInTheDocument()
  })

  it('prints the sealed v1 date for the sealed v1 row', async () => {
    lookup.mockResolvedValue(sealedRow)
    await renderPage()
    // Twice over, and both are right: the annexe's own label, and the date the
    // sealed body itself states. What matters is that neither is a literal in
    // this page -- see "hard-codes no date inside the annexe" below.
    expect(screen.getAllByText(/Effective September 13, 2026/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Version 1/).length).toBeGreaterThan(0)
  })

  /**
   * The page now legitimately carries two dates: its own "Last updated" for
   * sections 1 to 15, and the sealed row's effective date for the annexe. That
   * is the one thing LegalPage's `dateLine` prop was built to prevent, so the
   * page has to tell a reader which date governs which document rather than
   * leaving two numbers to be guessed between.
   */
  it('tells the reader which of the two dates governs the notice', async () => {
    lookup.mockResolvedValue(sealedRow)
    await renderPage()
    // "Last updated" appears twice by design: the header's own date line, and
    // the sentence in the annexe explaining what that date does and does not
    // cover. One without the other is the failure.
    expect(screen.getAllByText(/Last updated/).length).toBeGreaterThan(1)
    expect(
      screen.getAllByText(/date at the top of this page dates the\s+hand-written sections/i).length
    ).toBeGreaterThan(0)
  })

  /**
   * The completeness banner fires because LEGAL.* entity details are unset. It
   * is about the hand-written sections. Sitting above a sealed HIPAA notice it
   * would otherwise read as doubt about the notice.
   */
  it('scopes the unfinished-details banner away from the sealed notice', async () => {
    lookup.mockResolvedValue(sealedRow)
    await renderPage()
    expect(
      screen.getByText(/that warning is about those\s+same hand-written sections/i)
    ).toBeInTheDocument()
  })

  it('says the annexe covers clinical care only, and does not extend HIPAA', async () => {
    lookup.mockResolvedValue(sealedRow)
    await renderPage()
    expect(screen.getAllByText(/licensed clinical therapist/i).length).toBeGreaterThan(0)
    expect(
      screen.getAllByText(/HIPAA does not apply to them, and this annexe\s+does not extend it/i)
        .length
    ).toBeGreaterThan(0)
  })

  it("carries none of the retired notice's claims around the sealed body", async () => {
    lookup.mockResolvedValue(sealedRow)
    await renderPage()
    for (const phrase of FORBIDDEN) expect(document.body.textContent).not.toMatch(phrase)
  })

  it('still offers the acknowledgement page, which records against the sealed hash', async () => {
    lookup.mockResolvedValue(sealedRow)
    await renderPage()
    const anchors = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(anchors).toContain('/privacy-notice')
  })
})

describe('the annexe with nothing seeded', () => {
  it('says the notice is unavailable and gives the privacy contact', async () => {
    lookup.mockRejectedValue(new Error('No active NOTICE_OF_PRIVACY_PRACTICES document'))
    await renderPage()
    const alert = screen.getByTestId('npp-unavailable')
    expect(alert).toHaveTextContent(/temporarily unavailable/)
    expect(screen.getByRole('link', { name: 'privacy@myvow.online' })).toHaveAttribute(
      'href',
      'mailto:privacy@myvow.online'
    )
  })

  // Degrading honestly means no notice text at all, not a fallback copy.
  it('renders no notice text of its own', async () => {
    lookup.mockRejectedValue(new Error('nothing seeded'))
    await renderPage()
    expect(screen.queryByTestId('npp-body')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/Uses and Disclosures|Your Individual Rights/i)
  })

  // The rest of the privacy policy is hand-written and must survive an
  // unreadable ledger: a database outage cannot take the whole policy down.
  it('still renders the policy around the missing annexe', async () => {
    lookup.mockRejectedValue(new Error('nothing seeded'))
    await renderPage()
    expect(screen.getByText(/1\. Who we are/)).toBeInTheDocument()
    expect(screen.getByText(/9\. How long we keep data/)).toBeInTheDocument()
  })
})

describe('the annexe source', () => {
  it.each(FORBIDDEN.map((re) => [re.source, re]))('never contains %s', (_label, re) => {
    expect(source).not.toMatch(re)
  })

  /**
   * Scoped to the annexe rather than the whole file, which is the only way this
   * assertion survives the move: the hand-written sections above are full of
   * legitimate dates and prose. What must not happen is a date being typed
   * into the annexe, because the row's own date is the only true one.
   */
  it('hard-codes no date inside the annexe', () => {
    const start = source.indexOf('id="clinical-npp"')
    expect(start).toBeGreaterThan(-1)
    const annexe = source.slice(start)
    expect(annexe).not.toMatch(
      /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}/
    )
  })

  it('reads the notice from the ledger rather than from a constant', () => {
    expect(source).toContain("activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')")
    // npp-text holds how a version gets INTO the ledger, never how it comes out.
    expect(source).not.toMatch(/CLINICAL_NPP_V1/)
  })

  /**
   * The ledger, not the build, decides which version is in force. A statically
   * rendered page would keep posting v1 after v2 was seeded -- which is the
   * reason the old /npp page carried this same directive.
   */
  it('is dynamic, so a newly seeded version is served', () => {
    expect(source).toMatch(/export const dynamic = 'force-dynamic'/)
  })

  it('describes the clinical scope in its metadata', () => {
    expect(String(metadata.description)).toMatch(/licensed clinical therapist/)
    for (const phrase of FORBIDDEN) expect(String(metadata.description)).not.toMatch(phrase)
  })
})

describe('/npp, the address the notice was published at', () => {
  /**
   * 45 CFR 164.520(c)(3) requires the notice to be posted on the website, and
   * /npp is the URL that was published for it. A regulator following a cited
   * link to a 404 is the exact failure the posting requirement exists to
   * prevent, so the route redirects rather than being deleted.
   */
  const redirectSource = readFileSync(
    path.join(process.cwd(), 'src', 'app', '(main)', 'npp', 'page.tsx'),
    'utf8'
  )

  it('redirects to the annexe instead of 404ing', () => {
    expect(redirectSource).toContain("redirect('/privacy#clinical-npp')")
  })

  it('leaves the acknowledgement page alone, because that one records consent', () => {
    expect(redirectSource).not.toMatch(/redirect\('\/privacy-notice/)
  })
})
