const sendMail = jest.fn()

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: () => ({ sendMail: (...a: unknown[]) => sendMail(...a) }) },
}))

import { readFileSync } from 'fs'
import { join } from 'path'
import {
  brandForHost,
  brandName,
  sendAccountPasswordResetEmail,
  sendAccountVerificationCodeEmail,
  sendAccountVerificationEmail,
  sendAccountWelcomeEmail,
} from '@/lib/auth-brand'
import { brandCopy } from '@/lib/auth-brand-copy'

/**
 * The reported bug, pinned down.
 *
 * A ChatRestore sign-up was sent MyVow-branded mail whose confirmation link
 * pointed at NEXT_PUBLIC_SITE_URL -- the main site -- so clicking it dropped
 * the new user on the members area of a product they had not signed up for.
 * Every assertion below is about keeping the two account systems apart: whose
 * name is on the message, and which host its links come back to.
 *
 * What is deliberately NOT asserted is any separation of identity. One email
 * is one person across the platform and a member reaches ChatRestore from
 * their dashboard without signing out; the brand changes the envelope and the
 * destination, never the account.
 */

const MAIN = 'http://localhost:3000'

beforeEach(() => {
  jest.clearAllMocks()
  sendMail.mockResolvedValue(undefined)
  process.env.SMTP_HOST = 'smtp.example.test'
  process.env.NEXT_PUBLIC_SITE_URL = MAIN
  process.env.NEXT_PUBLIC_APP_URL = MAIN
})

afterEach(() => {
  delete process.env.SMTP_HOST
  delete process.env.NEXT_PUBLIC_SITE_URL
  delete process.env.NEXT_PUBLIC_APP_URL
  delete process.env.NEXT_PUBLIC_CHATRESTORE_URL
  delete process.env.CHATRESTORE_EMAIL_FROM
  delete process.env.EMAIL_FROM
})

/** The one message the transport was handed. */
function sent(): { from: string; to: string; subject: string; html: string } {
  expect(sendMail).toHaveBeenCalledTimes(1)
  return sendMail.mock.calls[0][0]
}

describe('brandForHost', () => {
  it('reads ChatRestore from its own subdomain', () => {
    expect(brandForHost('chatrestore.localhost:3000')).toBe('CHATRESTORE')
    expect(brandForHost('chatrestore.myvow.online')).toBe('CHATRESTORE')
  })

  // The retired subdomain is deliberately NOT handled here. The middleware
  // forwards it with a 308 before any handler runs, and a 308 preserves the
  // method and the body, so nothing reaches this function on the old name --
  // and __tests__/branding.test.ts requires that the old host be named in the
  // middleware that forwards it and nowhere else.
  it('leaves the retired subdomain to the middleware that forwards it', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'lib', 'auth-brand.ts'), 'utf8')
    expect(src).not.toContain('myvowai')
  })

  it('is case-insensitive, because a Host header need not be lowercase', () => {
    expect(brandForHost('ChatRestore.LocalHost:3000')).toBe('CHATRESTORE')
  })

  it('reads MyVow for the main site, the coach site and anything unknown', () => {
    expect(brandForHost('localhost:3000')).toBe('MYVOW')
    expect(brandForHost('www.myvow.online')).toBe('MYVOW')
    expect(brandForHost('coach.localhost:3000')).toBe('MYVOW')
  })

  // A missing header must not be able to send ChatRestore's mail to a MyVow
  // member; MyVow is the safe default because it is the product the shared
  // endpoints were always written for.
  it('falls back to MyVow when there is no host at all', () => {
    expect(brandForHost(null)).toBe('MYVOW')
    expect(brandForHost(undefined)).toBe('MYVOW')
    expect(brandForHost('')).toBe('MYVOW')
  })

  it('names the two products', () => {
    expect(brandName('CHATRESTORE')).toBe('ChatRestore')
    expect(brandName('MYVOW')).toBe('MyVow')
  })
})

describe('the verification email', () => {
  it('sends ChatRestore a link back to ChatRestore, not to the main site', async () => {
    await sendAccountVerificationEmail({
      brand: 'CHATRESTORE',
      to: 'new@example.test',
      name: 'Ada',
      token: 'tok-123',
    })

    const mail = sent()
    expect(mail.subject).toContain('ChatRestore')
    expect(mail.subject).not.toContain('MyVow')
    // The whole bug, in one assertion: the confirmation link must be on
    // ChatRestore's host so confirming an address lands in the workspace.
    expect(mail.html).toContain('http://chatrestore.localhost:3000/verify-email?token=tok-123')
    expect(mail.html).not.toContain('http://localhost:3000/verify-email')
  })

  it('leaves the MyVow email exactly as it was', async () => {
    await sendAccountVerificationEmail({
      brand: 'MYVOW',
      to: 'member@example.test',
      name: 'Ada',
      token: 'tok-456',
    })

    const mail = sent()
    expect(mail.subject).toContain('MyVow')
    expect(mail.html).toContain('http://localhost:3000/verify-email?token=tok-456')
    expect(mail.html).not.toContain('chatrestore.')
  })

  it('escapes the name, which comes straight from the sign-up form', async () => {
    await sendAccountVerificationEmail({
      brand: 'CHATRESTORE',
      to: 'new@example.test',
      name: '<img src=x onerror=alert(1)>',
      token: 'tok-789',
    })

    const mail = sent()
    expect(mail.html).not.toContain('<img src=x')
    expect(mail.html).toContain('&lt;img src=x')
  })
})

describe('the welcome email', () => {
  it('describes ChatRestore and points at the workspace', async () => {
    await sendAccountWelcomeEmail({ brand: 'CHATRESTORE', to: 'new@example.test', name: 'Ada' })

    const mail = sent()
    expect(mail.subject).toBe('Welcome to ChatRestore')
    expect(mail.html).toContain('http://chatrestore.localhost:3000/app')
    // The MyVow welcome lists workshops and volunteering, which is a fair
    // description of the membership and a baffling one to send someone who
    // signed up for a model.
    expect(mail.html).not.toMatch(/workshops|volunteer/i)
  })

  it('still sends the membership welcome for MyVow', async () => {
    await sendAccountWelcomeEmail({ brand: 'MYVOW', to: 'member@example.test', name: 'Ada' })
    expect(sent().subject).toContain('MyVow')
  })
})

describe('the password reset email', () => {
  it('returns a ChatRestore member to ChatRestore', async () => {
    await sendAccountPasswordResetEmail({
      brand: 'CHATRESTORE',
      to: 'member@example.test',
      name: 'Ada',
      token: 'reset-1',
    })

    const mail = sent()
    expect(mail.subject).toContain('ChatRestore')
    expect(mail.html).toContain('http://chatrestore.localhost:3000/reset-password?token=reset-1')
  })

  it('returns a MyVow member to the main site', async () => {
    await sendAccountPasswordResetEmail({
      brand: 'MYVOW',
      to: 'member@example.test',
      name: 'Ada',
      token: 'reset-2',
    })
    expect(sent().html).toContain('http://localhost:3000/reset-password?token=reset-2')
  })
})

describe('the verification code email', () => {
  it('names ChatRestore in the sentence that stops a phishing attempt', async () => {
    await sendAccountVerificationCodeEmail({
      brand: 'CHATRESTORE',
      to: 'member@example.test',
      code: '123456',
      minutes: 5,
    })

    const mail = sent()
    expect(mail.subject).toBe('Your ChatRestore verification code')
    expect(mail.subject).not.toContain('123456')
    expect(mail.html).toContain('123456')
    expect(mail.html).toContain('ChatRestore will never ask you for this code')
    // A code mail that contains a link teaches the reader that a code mail
    // contains a link, and the next one will not be ours.
    expect(mail.html).not.toMatch(/href=/i)
  })

  it('keeps the step-up wording clear of sign-in and password advice', async () => {
    await sendAccountVerificationCodeEmail({
      brand: 'CHATRESTORE',
      to: 'member@example.test',
      code: '654321',
      minutes: 5,
      purpose: 'STEP_UP',
    })

    const { html } = sent()
    expect(html).toContain('continue where you left off')
    expect(html).not.toContain('change your password')
    // The preview may be read by whoever she closed the screen against.
    expect(html).not.toMatch(/counsel|panic/i)
  })

  // sendEmail no-ops without SMTP_HOST, which for a newsletter is a harmless
  // dev convenience and for a code is a reported delivery that never happened.
  it('refuses rather than pretending, when SMTP is not configured', async () => {
    delete process.env.SMTP_HOST
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})

    await expect(
      sendAccountVerificationCodeEmail({
        brand: 'CHATRESTORE',
        to: 'member@example.test',
        code: '111222',
        minutes: 5,
      })
    ).rejects.toThrow(/SMTP_HOST/)

    expect(sendMail).not.toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('111222')
    log.mockRestore()
  })
})

describe('the sender address', () => {
  it('uses ChatRestores own address when one is configured', async () => {
    process.env.EMAIL_FROM = 'MyVow <noreply@myvow.test>'
    process.env.CHATRESTORE_EMAIL_FROM = 'ChatRestore <noreply@chatrestore.test>'

    await sendAccountWelcomeEmail({ brand: 'CHATRESTORE', to: 'new@example.test', name: 'Ada' })
    expect(sent().from).toBe('ChatRestore <noreply@chatrestore.test>')
  })

  it('falls back to EMAIL_FROM rather than sending as nobody', async () => {
    process.env.EMAIL_FROM = 'MyVow <noreply@myvow.test>'
    await sendAccountWelcomeEmail({ brand: 'CHATRESTORE', to: 'new@example.test', name: 'Ada' })
    expect(sent().from).toBe('MyVow <noreply@myvow.test>')
  })

  it('leaves MyVow mail on the MyVow address even when ChatRestore has its own', async () => {
    process.env.EMAIL_FROM = 'MyVow <noreply@myvow.test>'
    process.env.CHATRESTORE_EMAIL_FROM = 'ChatRestore <noreply@chatrestore.test>'

    await sendAccountWelcomeEmail({ brand: 'MYVOW', to: 'member@example.test', name: 'Ada' })
    expect(sent().from).toBe('MyVow <noreply@myvow.test>')
  })
})

describe('the shared auth pages', () => {
  // The hardcoded /auth/c/login on the confirmation screen is what handed a
  // confirmed ChatRestore user to the membership login.
  it('sends each brand to its own sign-in and sign-up', () => {
    expect(brandCopy('CHATRESTORE').loginPath).toBe('/login')
    expect(brandCopy('CHATRESTORE').registerPath).toBe('/signup')
    expect(brandCopy('CHATRESTORE').home).toBe('/app')

    expect(brandCopy('MYVOW').loginPath).toBe('/auth/c/login')
    expect(brandCopy('MYVOW').registerPath).toBe('/register')
    expect(brandCopy('MYVOW').home).toBe('/client/dashboard')
  })

  it('names the right company in the never-ask-for-the-code sentence', () => {
    expect(brandCopy('CHATRESTORE').confirmed).toContain('ChatRestore will never ask you')
    expect(brandCopy('CHATRESTORE').confirmed).not.toContain('MyVow')
    expect(brandCopy('MYVOW').confirmed).toContain('MyVow will never ask you')
  })
})
