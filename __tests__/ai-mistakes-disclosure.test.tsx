import { render, screen } from '@testing-library/react'
import TermsPage from '@/app/(main)/terms/page'
import {
  AI_DISCLOSURE_TERMS_PATH,
  AI_DISCLOSURE_TEXT,
  AiDisclosureNote,
} from '@/components/chatrestore/AiDisclosureNote'
import { WebSources } from '@/components/chatrestore/WebSources'
import { COMPANY } from '@/lib/company'

/**
 * The owner's disclosure (2026-11-06): every ChatRestore conversation ends by
 * saying it is AI and that AI makes mistakes, in small but readable type, and
 * the Terms carry the clause that line points at. The chat line links to an
 * anchor, so the anchor has to exist or the link goes nowhere.
 */
describe('the AI-makes-mistakes line under every conversation', () => {
  it('says it is AI, that AI makes mistakes, and that using it is agreement', () => {
    render(<AiDisclosureNote />)
    const note = screen.getByTestId('ai-disclosure')
    expect(note).toHaveTextContent('I am AI, and AI makes mistakes.')
    expect(note).toHaveTextContent('Using me means you agree to this.')
    expect(AI_DISCLOSURE_TEXT).toMatch(/AI makes mistakes/)
  })

  // Small, not hidden: below 11px it stops being a disclosure.
  it('is small but not smaller than 11px', () => {
    render(<AiDisclosureNote tone="dark" />)
    expect(screen.getByTestId('ai-disclosure').className).toContain('text-[11px]')
  })

  it('links to the clause in the Terms', () => {
    render(<AiDisclosureNote />)
    expect(screen.getByRole('link', { name: 'Terms' }).getAttribute('href')).toMatch(
      /\/terms#ai-makes-mistakes$/
    )
    expect(AI_DISCLOSURE_TERMS_PATH).toBe('/terms#ai-makes-mistakes')
  })
})

describe('section 4a of the Terms', () => {
  beforeEach(() => {
    render(<TermsPage />)
  })

  it('exists at the anchor the chat line links to', () => {
    const heading = screen.getByRole('heading', { name: /4a\. AI makes mistakes/ })
    expect(heading.id).toBe('ai-makes-mistakes')
  })

  it('carries the hold-harmless clause, naming the company', () => {
    expect(screen.getAllByText(/is not liable for any mistake the AI may make/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(new RegExp(`You hold harmless\\s+${COMPANY.legalName}`)).length).toBeGreaterThan(0)
  })

  // A clause that claimed to exclude what the law will not let us exclude
  // would be the one a court strikes first. Section 11 carries the carve-out;
  // 4a has to say it works under it.
  it('keeps the statutory carve-out', () => {
    expect(screen.getAllByText(/works alongside sections 4.2, 11 and 12/).length).toBeGreaterThan(0)
  })

  it('survives termination with the other liability sections', () => {
    expect(screen.getAllByText(/Sections 4a, 6, 7, 11, 12, 13 and 16 survive termination/).length).toBeGreaterThan(0)
  })
})

describe('the sources under a web-informed answer', () => {
  it('lists each page as a link that sends no referrer', () => {
    render(<WebSources sources={[{ title: 'Legal separation', url: 'https://example.org/sep' }]} />)
    const link = screen.getByRole('link', { name: /Legal separation/ })
    expect(link.getAttribute('href')).toBe('https://example.org/sep')
    expect(link.getAttribute('rel')).toContain('noreferrer')
  })

  it('renders nothing without sources, and never a non-https link', () => {
    const { container } = render(
      <WebSources sources={[{ title: 'x', url: 'javascript:alert(1)' }, { title: 'y', url: 'http://example.org' }]} />
    )
    expect(container).toBeEmptyDOMElement()
  })
})
