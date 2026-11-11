/**
 * /church is public marketing copy aimed at pastors. Its first draft claimed
 * the platform was HIPAA-compliant, described envelope encryption as "row-level
 * AES-256", promised that "any indicator" of danger froze the chat, had buttons
 * that went nowhere and a form that discarded what a pastor typed, and sold
 * prices that contradicted src/lib/pricing.ts. Those are still forbidden below.
 *
 * Some claims removed in that first pass were TRUE and have been restored on
 * the owner's evidence: MyVow IS a Delaware Public Benefit Corporation, the
 * church price list ($199 / $399 / $799+, with Impact as the popular plan) is
 * real, and the 15-20% figure is kept as what pastors report. Those now have
 * positive tests pinning the new truth, further down.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { existsSync, readFileSync } from 'fs'
import path from 'path'

// The page reads two constants from modules that import Prisma; nothing here
// touches the database.
jest.mock('@/lib/prisma', () => ({ prisma: {} }))

import ChurchB2BPage, { metadata } from '@/app/(main)/church/page'
import { BriefingRequestForm, BRIEFING_ENDPOINT } from '@/components/church/BriefingRequestForm'
import { CHURCH_TIERS } from '@/lib/pricing'
import { COMPANY } from '@/lib/company'
import {
  BRIEFING_PRIVACY_NOTICE,
  BRIEFING_PRIVACY_NOTICE_VERSION,
} from '@/lib/church/briefing-request-schema'

const ROOT = process.cwd()
const PAGE_SOURCE = path.join(ROOT, 'src', 'app', '(main)', 'church', 'page.tsx')
const FORM_SOURCE = path.join(ROOT, 'src', 'components', 'church', 'BriefingRequestForm.tsx')
const SCHEMA_SOURCE = path.join(ROOT, 'src', 'lib', 'church', 'briefing-request-schema.ts')

/** Dashes built at runtime: literal ones would be transliterated in this repo. */
const DASHES = String.fromCharCode(0x2013, 0x2014)

/** Claims removed from the page because nothing in the platform supports them. */
const FORBIDDEN: Array<[string, RegExp]> = [
  ['HIPAA-compliant', /HIPAA[\s-]*compliant/i],
  ['row-level AES', /row[\s-]*level/i],
  ['any indicator', /any\s+indicator/i],
  ['immediately freezes', /immediately\s+freez/i],
  ['premiere', /premi[e]re/i],
  ['completely anonymized', /completely\s+anonymi/i],
  ['real-time', /real[\s-]*time/i],
  ['launching this fall', /launching\s+this\s+fall/i],
  ['initial cohort', /initial\s+cohort/i],
  ['setup fees', /setup\s+fees/i],
  ['monetizing is forbidden', /forbidden/i],
  ['absolute confidence', /absolute\s+confidence/i],
  ['free mobile', /free\s+mobile/i],
  ['Pastor-in-Pocket', /pastor[\s-]*in[\s-]*pocket/i],
]

// Retained so the ASCII assertion below still builds after the 15-20% regex
// (which used them) moved out of FORBIDDEN and into a positive test.
void DASHES

beforeEach(() => {
  jest.restoreAllMocks()
})

function pageText(): string {
  return document.body.textContent ?? ''
}

describe('/church claims', () => {
  it.each(FORBIDDEN)('never renders "%s"', (_label, pattern) => {
    render(<ChurchB2BPage />)
    expect(pageText()).not.toMatch(pattern)
    expect(String(metadata.title)).not.toMatch(pattern)
    expect(String(metadata.description)).not.toMatch(pattern)
  })

  it('keeps the removed claims out of the rendered copy and the form notice', () => {
    // The page source mentions some of them in its header comment, on
    // purpose, so the source check is on the form and notice files, which
    // should never need to.
    const sources = [FORM_SOURCE, SCHEMA_SOURCE].map((f) => readFileSync(f, 'utf8')).join('\n')
    for (const [, pattern] of FORBIDDEN) expect(sources).not.toMatch(pattern)
  })

  it('states the actual HIPAA scope: the clinical lane only', () => {
    render(<ChurchB2BPage />)
    const text = pageText()
    expect(text).toMatch(/HIPAA applies to one part of MyVow: sessions with licensed clinical therapists/)
    expect(text).toMatch(/ChatRestore, pastoral coaching, courses and community .* HIPAA does not cover them/)
  })

  it('describes envelope encryption, not row-level encryption', () => {
    render(<ChurchB2BPage />)
    expect(pageText()).toMatch(/envelope encryption/)
    expect(pageText()).toMatch(/AES-256-GCM/)
  })

  it('names the World English Bible as the corpus quotations are checked against', () => {
    render(<ChurchB2BPage />)
    expect(pageText()).toMatch(/World English Bible/)
    expect(pageText()).not.toMatch(/\b(ESV|NIV|NASB|NKJV)\b/)
  })

  it('says the platform is not yet available rather than implying it is live', () => {
    render(<ChurchB2BPage />)
    expect(pageText()).toMatch(/not yet open to churches/)
    // Billing runs through Stripe from the church dashboard once a church is
    // set up; the page says so rather than offering a buy button here.
    expect(pageText()).toMatch(/subscribes to Community or Impact by card from the church dashboard, through Stripe/)
    expect(pageText()).toMatch(/Enterprise is agreed with each network directly/)
  })

  it('has metadata true to the page', () => {
    expect(metadata.title).toBe('MyVow for Churches')
    expect(String(metadata.description)).toMatch(/In development/)
  })

  it('is plain ASCII in every file it is built from', () => {
    for (const file of [PAGE_SOURCE, FORM_SOURCE, SCHEMA_SOURCE]) {
      const text = readFileSync(file, 'utf8')
      const nonAscii = [...text].filter((ch) => (ch.codePointAt(0) ?? 0) > 0x7e && ch !== '\n')
      expect({ file, nonAscii }).toEqual({ file, nonAscii: [] })
    }
  })
})

describe('/church pricing', () => {
  it('shows exactly the published CHURCH_TIERS prices, in order', () => {
    render(<ChurchB2BPage />)
    const prices = screen.getAllByTestId('tier-price').map((el) => el.textContent)
    expect(prices).toEqual(CHURCH_TIERS.map((t) => t.price))
  })

  it('renders the church list, not the per-seat practitioner list', () => {
    render(<ChurchB2BPage />)
    // The church prices are monthly and distinct from the $25/$40 seat plans.
    expect(screen.getByText('$199')).toBeTruthy()
    expect(screen.getByText('$399')).toBeTruthy()
    expect(screen.getByText('$799+')).toBeTruthy()
  })

  it('shows each tier with its name, size and cadence from pricing.ts', () => {
    const { container } = render(<ChurchB2BPage />)
    for (const tier of CHURCH_TIERS) {
      const card = container.querySelector(`[data-tier="${tier.id}"]`) as HTMLElement
      expect(card).not.toBeNull()
      expect(within(card).getByText(tier.name)).toBeTruthy()
      expect(within(card).getByText(tier.size)).toBeTruthy()
      if (tier.cadence) expect(card.textContent).toContain(`${tier.price}${tier.cadence}`)
    }
    expect(container.querySelectorAll('[data-tier]')).toHaveLength(CHURCH_TIERS.length)
  })

  it('puts the badge on the popular plan, and only that one, as text', () => {
    const { container } = render(<ChurchB2BPage />)
    const badges = screen.getAllByTestId('tier-badge')
    expect(badges).toHaveLength(1)
    expect(badges[0].textContent).toBe('Most Popular')
    const impact = container.querySelector('[data-tier="IMPACT"]') as HTMLElement
    expect(within(impact).getByTestId('tier-badge')).toBeTruthy()
  })
})

describe('/church restored claims', () => {
  it('names the corporation as a Public Benefit Corporation', () => {
    render(<ChurchB2BPage />)
    expect(pageText()).toContain(COMPANY.legalName)
    expect(pageText()).toContain(COMPANY.entityType)
    expect(pageText()).toMatch(/public benefit corporation/i)
  })

  it('keeps the 15-20% pastoral-time figure, attributed to what pastors report', () => {
    render(<ChurchB2BPage />)
    expect(pageText()).toMatch(/15-20%/)
    expect(pageText()).toMatch(/pastors\s+routinely\s+tell\s+us/i)
  })

  it('states the safety filter can miss', () => {
    render(<ChurchB2BPage />)
    expect(pageText()).toMatch(/no filter catches every case/i)
  })

  it('follows the HIPAA scope with what protects the other lanes', () => {
    render(<ChurchB2BPage />)
    const text = pageText()
    expect(text).toMatch(/HIPAA applies to one part of MyVow/)
    expect(text).toMatch(/not the same as unprotected/i)
    expect(text).toMatch(/mandated reporters/i)
  })
})

describe('/church calls to action', () => {
  it('every link goes somewhere real', () => {
    const { container } = render(<ChurchB2BPage />)
    const links = Array.from(container.querySelectorAll('a'))
    expect(links.length).toBeGreaterThan(0)
    for (const a of links) {
      const href = a.getAttribute('href') ?? ''
      if (href.startsWith('#')) {
        expect(container.querySelector(href)).not.toBeNull()
      } else {
        expect(href).toMatch(/^\/[a-z]/)
        const page = path.join(ROOT, 'src', 'app', '(main)', href.slice(1), 'page.tsx')
        expect({ href, exists: existsSync(page) }).toEqual({ href, exists: true })
      }
    }
  })

  it('every button is the form submit, and the form posts to the real route', () => {
    const { container } = render(<ChurchB2BPage />)
    const buttons = Array.from(container.querySelectorAll('button'))
    expect(buttons).toHaveLength(1)
    const [submit] = buttons
    expect(submit.getAttribute('type')).toBe('submit')
    const form = submit.closest('form') as HTMLFormElement
    expect(form).not.toBeNull()
    expect(form.getAttribute('action')).toBe(BRIEFING_ENDPOINT)
    expect(form.getAttribute('method')).toBe('post')
    expect(existsSync(path.join(ROOT, 'src', 'app', 'api', 'church', 'briefing-requests', 'route.ts'))).toBe(true)
    expect(BRIEFING_ENDPOINT).toBe('/api/church/briefing-requests')
  })

  it('puts the form inside the section every CTA targets', () => {
    const { container } = render(<ChurchB2BPage />)
    const anchors = Array.from(container.querySelectorAll('a[href^="#"]'))
    expect(anchors.length).toBeGreaterThanOrEqual(1 + CHURCH_TIERS.length)
    for (const a of anchors) {
      const target = container.querySelector(a.getAttribute('href') as string)
      expect(target?.querySelector('form')).not.toBeNull()
    }
  })
})

describe('BriefingRequestForm', () => {
  function fill() {
    fireEvent.change(screen.getByLabelText(/Leader Name/), { target: { value: 'Pastor Ann' } })
    fireEvent.change(screen.getByLabelText(/Church Email Address/), { target: { value: 'Ann@Church.test' } })
    fireEvent.change(screen.getByLabelText(/Church Name/), { target: { value: 'Grace' } })
    fireEvent.change(screen.getByLabelText(/Weekly Attendance/), { target: { value: '250' } })
  }

  function mockFetch(status: number, body: unknown) {
    const fn = jest.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }))
    ;(global as unknown as { fetch: unknown }).fetch = fn
    return fn
  }

  it('shows the privacy notice at the point of collection, with the policy link', () => {
    render(<BriefingRequestForm />)
    expect(screen.getByText(BRIEFING_PRIVACY_NOTICE.collected)).toBeTruthy()
    expect(screen.getByText(BRIEFING_PRIVACY_NOTICE.purpose)).toBeTruthy()
    expect(screen.getByText(BRIEFING_PRIVACY_NOTICE.access)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'privacy policy' }).getAttribute('href')).toBe('/privacy')
  })

  it('posts the fields and the notice version to the route, and confirms only on success', async () => {
    const fetchMock = mockFetch(201, { ok: true })
    render(<BriefingRequestForm />)
    fill()
    fireEvent.submit(screen.getByRole('button', { name: /Request a Church Briefing/ }).closest('form')!)

    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(BRIEFING_ENDPOINT)
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({
      leaderName: 'Pastor Ann',
      email: 'Ann@Church.test',
      churchName: 'Grace',
      weeklyAttendance: '250',
      privacyNoticeVersion: BRIEFING_PRIVACY_NOTICE_VERSION,
    })
    expect(screen.getByRole('status').textContent).toMatch(/No automatic confirmation email is sent/)
  })

  it('shows the server error and the fields to fix, and no success', async () => {
    mockFetch(400, { ok: false, error: 'Please check the highlighted fields.', fields: ['email'] })
    render(<BriefingRequestForm />)
    fill()
    fireEvent.submit(screen.getByRole('button', { name: /Request a Church Briefing/ }).closest('form')!)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Please check the highlighted fields/)
    expect(alert.textContent).toMatch(/email address/)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByLabelText(/Church Email Address/).getAttribute('aria-invalid')).toBe('true')
  })

  it('says the request was not sent when the network fails', async () => {
    ;(global as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      throw new Error('offline')
    })
    render(<BriefingRequestForm />)
    fill()
    fireEvent.submit(screen.getByRole('button', { name: /Request a Church Briefing/ }).closest('form')!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/was not sent/)
  })

  it('does not treat a 2xx without ok:true as saved', async () => {
    mockFetch(200, { ok: false })
    render(<BriefingRequestForm />)
    fill()
    fireEvent.submit(screen.getByRole('button', { name: /Request a Church Briefing/ }).closest('form')!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/not saved/)
  })

  it('carries the notice version for a post made without scripts', () => {
    const { container } = render(<BriefingRequestForm />)
    const hidden = container.querySelector('input[name="privacyNoticeVersion"]') as HTMLInputElement
    expect(hidden.value).toBe(BRIEFING_PRIVACY_NOTICE_VERSION)
  })

  it('shows the outcome of a post made without scripts', () => {
    window.history.replaceState(null, '', '/church?briefing=limited')
    render(<BriefingRequestForm />)
    expect(screen.getByRole('alert').textContent).toMatch(/Too many requests/)
    window.history.replaceState(null, '', '/church?briefing=sent')
    render(<BriefingRequestForm />)
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
    window.history.replaceState(null, '', '/')
  })
})
