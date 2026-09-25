/**
 * /npp is the public posting of the ONE Notice of Privacy Practices: the
 * sealed, clinical-only document in the ledger. It used to be a second,
 * hand-written, platform-wide notice. These tests pin that the body comes
 * from the ledger, that nothing hand-written replaces it when the ledger is
 * empty, and that the old notice's defects cannot come back.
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
import NoticeOfPrivacyPracticesPage, { metadata } from '@/app/(main)/npp/page'

const lookup = activeDisclosureFor as jest.Mock
const PAGE_SOURCE = path.join(process.cwd(), 'src', 'app', '(main)', 'npp', 'page.tsx')

/** Phrases from the retired hand-written notice that must never return. */
const FORBIDDEN = [/zero-sharing/i, /spiritual counseling/i, /Imperial/i]

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => (console.error as jest.Mock).mockRestore())

async function renderPage() {
  render(await NoticeOfPrivacyPracticesPage())
}

describe('/npp with a sealed notice in the ledger', () => {
  // A body no source file contains: if it appears, it came from the lookup.
  const SENTINEL = 'Ledger body sentinel 7f3a -- only the database says this.'

  it('asks the ledger for the clinical notice, not the engagement disclosure', async () => {
    lookup.mockResolvedValue({
      bodyMarkdown: SENTINEL,
      version: 4,
      effectiveFrom: new Date('2027-02-01T00:00:00Z'),
    })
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
    expect(screen.getByText('Effective February 1, 2027 - Version 4')).toBeInTheDocument()
  })

  it('prints the sealed v1 date for the sealed v1 row', async () => {
    lookup.mockResolvedValue({
      bodyMarkdown: CLINICAL_NPP_V1.body,
      version: CLINICAL_NPP_V1.version,
      effectiveFrom: CLINICAL_NPP_V1.effectiveFrom,
    })
    await renderPage()
    expect(screen.getByText('Effective September 13, 2026 - Version 1')).toBeInTheDocument()
    expect(screen.queryByText(/Last updated/)).not.toBeInTheDocument()
    expect(screen.queryByText(/August 2[56], 2026/)).not.toBeInTheDocument()
  })

  it('carries none of the retired notice\'s claims around the sealed body', async () => {
    lookup.mockResolvedValue({
      bodyMarkdown: CLINICAL_NPP_V1.body,
      version: CLINICAL_NPP_V1.version,
      effectiveFrom: CLINICAL_NPP_V1.effectiveFrom,
    })
    await renderPage()
    for (const phrase of FORBIDDEN) expect(document.body.textContent).not.toMatch(phrase)
  })

  // The unfinished-entity banner says the page "shows placeholders"; this one
  // prints none of those details, so the banner would be untrue here.
  it('does not claim to show entity placeholders', async () => {
    lookup.mockResolvedValue({
      bodyMarkdown: SENTINEL,
      version: 1,
      effectiveFrom: new Date('2026-09-13T00:00:00Z'),
    })
    await renderPage()
    expect(screen.queryByText(/shows placeholders/)).not.toBeInTheDocument()
  })
})

describe('/npp with nothing seeded', () => {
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
    expect(document.body.textContent).not.toMatch(/Effective (January|February|March|April|May|June|July|August|September|October|November|December)/)
  })
})

describe('/npp source', () => {
  const source = readFileSync(PAGE_SOURCE, 'utf8')

  it.each(FORBIDDEN.map((re) => [re.source, re]))('never contains %s', (_label, re) => {
    expect(source).not.toMatch(re)
  })

  // No hand-written date anywhere in the page: the only date is the row's.
  it('contains no literal date', () => {
    expect(source).not.toMatch(
      /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}/
    )
  })

  it('is plain ASCII', () => {
    expect(Array.from(source).filter((ch) => ch.codePointAt(0)! > 127)).toEqual([])
  })

  it('describes the clinical scope in its metadata', () => {
    expect(String(metadata.description)).toMatch(/licensed clinical therapist/)
    for (const phrase of FORBIDDEN) expect(String(metadata.description)).not.toMatch(phrase)
  })
})
