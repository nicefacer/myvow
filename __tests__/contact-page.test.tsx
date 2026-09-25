/**
 * /contact printed details a visitor could act on, and every one of them was
 * invented: info@myvow.app on a domain the company does not own, a phone
 * number of +1 (555) 123-4567, a registered address of "123 Ministry Lane,
 * Faith City, FC 12345", and staffed office hours nobody sits. The form's
 * handler was preventDefault() followed by setSubmitted(true), so the message
 * never left the browser while the page said "Message Sent!" and promised a
 * reply within 24-48 hours.
 *
 * These tests keep each of those from coming back.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { readFileSync } from 'fs'
import path from 'path'

import ContactPage, { metadata } from '@/app/(main)/contact/page'
import { ContactForm, CONTACT_ENDPOINT } from '@/components/contact/ContactForm'
import { COMPANY } from '@/lib/company'
import { CRISIS_HOTLINES } from '@/lib/crisis-lock'
import {
  CONTACT_PRIVACY_NOTICE,
  CONTACT_PRIVACY_NOTICE_VERSION,
  CONTACT_SUBJECTS,
} from '@/lib/contact/contact-message-schema'

const ROOT = process.cwd()
const PAGE_SOURCE = path.join(ROOT, 'src', 'app', '(main)', 'contact', 'page.tsx')
const FORM_SOURCE = path.join(ROOT, 'src', 'components', 'contact', 'ContactForm.tsx')

/** Claims removed from the page because nothing supports them. */
const FORBIDDEN: Array<[string, RegExp]> = [
  ['a 555 placeholder number', /\(?555\)?[\s-]?\d{3}[\s-]?\d{4}/],
  ['123 Ministry Lane', /Ministry\s+Lane/i],
  ['Faith City', /Faith\s+City/i],
  ['the myvow.app domain', /myvow\.app/i],
  ['staffed office hours', /office\s+hours/i],
  ['a 24-48 hour reply promise', /24\s*-\s*48\s*hours/i],
]

function pageText(): string {
  return document.body.textContent ?? ''
}

describe('/contact claims', () => {
  it.each(FORBIDDEN)('never renders "%s"', (_label, pattern) => {
    render(<ContactPage />)
    expect(pageText()).not.toMatch(pattern)
    expect(String(metadata.description)).not.toMatch(pattern)
  })

  it('keeps the removed claims out of the source as well as the render', () => {
    // Comments are stripped first: both files quote what they replaced, on
    // purpose, so the next person to touch them knows why the details are
    // read from a module. The check is against the code.
    const code = [PAGE_SOURCE, FORM_SOURCE]
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    for (const [, pattern] of FORBIDDEN) expect(code).not.toMatch(pattern)
  })

  it('shows the real contact details, from the pinned company module', () => {
    render(<ContactPage />)
    expect(screen.getByText(COMPANY.supportEmail)).toBeTruthy()
    expect(screen.getByText(COMPANY.phone.display)).toBeTruthy()
    expect(pageText()).toContain(COMPANY.address.line1)
    expect(pageText()).toContain(COMPANY.address.postalCode)
    expect(screen.getByText(COMPANY.privacyEmail)).toBeTruthy()
  })

  it('says who operates the platform', () => {
    render(<ContactPage />)
    expect(pageText()).toContain(COMPANY.legalName)
    expect(pageText()).toContain(COMPANY.entityType)
  })

  it('makes the email and phone reachable, not just printed', () => {
    const { container } = render(<ContactPage />)
    expect(container.querySelector(`a[href="mailto:${COMPANY.supportEmail}"]`)).not.toBeNull()
    expect(container.querySelector(`a[href="tel:${COMPANY.phone.e164}"]`)).not.toBeNull()
  })

  it('warns that the form is not an emergency service, and gives the numbers', () => {
    render(<ContactPage />)
    expect(pageText()).toMatch(/not an emergency service/i)
    for (const line of CRISIS_HOTLINES) {
      expect(screen.getByText(line.number)).toBeTruthy()
    }
  })

  it('is plain ASCII in every file it is built from', () => {
    for (const file of [PAGE_SOURCE, FORM_SOURCE]) {
      const nonAscii = [...readFileSync(file, 'utf8')].filter((c) => c.codePointAt(0)! > 127)
      expect({ file, nonAscii }).toEqual({ file, nonAscii: [] })
    }
  })
})

describe('the contact form', () => {
  const realFetch = global.fetch

  afterEach(() => {
    global.fetch = realFetch
    jest.restoreAllMocks()
  })

  function fillIn() {
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Dana Okafor' } })
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'dana@example.test' } })
    fireEvent.change(screen.getByLabelText(/message/i), { target: { value: 'Please get in touch.' } })
  }

  it('posts to the real route, with the notice version it rendered', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) })
    global.fetch = fetchMock as unknown as typeof fetch

    const { container } = render(<ContactForm />)
    fillIn()
    fireEvent.submit(container.querySelector('form')!)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(CONTACT_ENDPOINT)
    expect(JSON.parse(init.body)).toMatchObject({
      name: 'Dana Okafor',
      email: 'dana@example.test',
      subject: 'general',
      privacyNoticeVersion: CONTACT_PRIVACY_NOTICE_VERSION,
    })
  })

  it('submits by POST to the real route without scripts, so nothing lands in a URL', () => {
    const { container } = render(<ContactForm />)
    const form = container.querySelector('form')!
    expect(form.getAttribute('method')).toBe('post')
    expect(form.getAttribute('action')).toBe(CONTACT_ENDPOINT)
  })

  it('offers exactly the subjects the route accepts', () => {
    render(<ContactForm />)
    const options = Array.from(
      (screen.getByLabelText(/subject/i) as HTMLSelectElement).options
    ).map((o) => o.value)
    expect(options).toEqual(CONTACT_SUBJECTS.map((s) => s.value))
  })

  it('tells the sender what is collected, before the button', () => {
    render(<ContactForm />)
    expect(screen.getByText(CONTACT_PRIVACY_NOTICE.collected)).toBeTruthy()
    expect(screen.getByText(CONTACT_PRIVACY_NOTICE.purpose)).toBeTruthy()
    expect(screen.getByText(CONTACT_PRIVACY_NOTICE.access)).toBeTruthy()
  })

  it('shows success only after the server confirms it', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) })
    global.fetch = fetchMock as unknown as typeof fetch

    const { container } = render(<ContactForm />)
    fillIn()
    expect(screen.queryByText(/message received/i)).toBeNull()

    fireEvent.submit(container.querySelector('form')!)
    expect(await screen.findByText(/message received/i)).toBeTruthy()
  })

  it('reports a failure instead of thanking the sender when the route refuses', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ ok: false, error: 'Too many messages have been sent.' }),
    }) as unknown as typeof fetch

    const { container } = render(<ContactForm />)
    fillIn()
    fireEvent.submit(container.querySelector('form')!)

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many messages have been sent.')
    expect(screen.queryByText(/message received/i)).toBeNull()
  })

  it('reports a failure when the request never reaches the server', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch

    const { container } = render(<ContactForm />)
    fillIn()
    fireEvent.submit(container.querySelector('form')!)

    expect(await screen.findByRole('alert')).toHaveTextContent(/was not sent/i)
    expect(screen.queryByText(/message received/i)).toBeNull()
  })

  it('names the fields the route rejected', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ ok: false, error: 'Please check the highlighted fields.', fields: ['email'] }),
    }) as unknown as typeof fetch

    const { container } = render(<ContactForm />)
    fillIn()
    fireEvent.submit(container.querySelector('form')!)

    expect(await screen.findByRole('alert')).toHaveTextContent('email address')
    expect(screen.getByLabelText(/^email$/i).getAttribute('aria-invalid')).toBe('true')
  })
})
