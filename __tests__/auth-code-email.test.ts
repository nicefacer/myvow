const sendMail = jest.fn()

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: () => ({ sendMail: (...a: unknown[]) => sendMail(...a) }) },
}))

import { sendVerificationCodeEmail } from '@/lib/email'

beforeEach(() => {
  jest.clearAllMocks()
  sendMail.mockResolvedValue(undefined)
})

afterEach(() => {
  delete process.env.SMTP_HOST
})

describe('sendVerificationCodeEmail', () => {
  // sendEmail returns quietly when SMTP_HOST is unset; that must not read as
  // a delivered code.
  it('rejects when SMTP is not configured instead of pretending it sent', async () => {
    delete process.env.SMTP_HOST
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    await expect(
      sendVerificationCodeEmail({ to: 'member@example.test', code: '123456', minutes: 5 })
    ).rejects.toThrow(/SMTP_HOST/)
    expect(sendMail).not.toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('123456')
    log.mockRestore()
  })

  it('puts the code in the body only, never the subject', async () => {
    process.env.SMTP_HOST = 'smtp.example.test'
    await sendVerificationCodeEmail({ to: 'member@example.test', code: '123456', minutes: 5 })
    const sent = sendMail.mock.calls[0][0]
    expect(sent.to).toBe('member@example.test')
    expect(sent.subject).not.toContain('123456')
    expect(sent.html).toContain('123456')
    expect(sent.html).toContain('expires in 5 minutes')
    expect(sent.html).not.toMatch(/href=/i)
  })

  // A step-up code reopens counseling a member closed or the safety pipeline
  // locked. Mail about signing in, telling her to change her password, would be
  // wrong and alarming at the worst moment.
  describe('by purpose', () => {
    async function send(purpose?: 'LOGIN' | 'STEP_UP') {
      process.env.SMTP_HOST = 'smtp.example.test'
      sendMail.mockClear()
      await sendVerificationCodeEmail({ to: 'member@example.test', code: '654321', minutes: 5, purpose })
      return sendMail.mock.calls[0][0] as { subject: string; html: string }
    }

    it('keeps the sign-in wording for LOGIN, and for a caller that names no purpose', async () => {
      for (const purpose of ['LOGIN', undefined] as const) {
        const { html } = await send(purpose)
        expect(html).toContain('finish signing in')
        expect(html).toContain('please change your password')
      }
    })

    it('says what is happening for STEP_UP, without sign-in wording or password advice', async () => {
      const { html } = await send('STEP_UP')
      expect(html).toContain('continue where you left off')
      expect(html).toContain('If you did not ask for this code')
      expect(html).not.toMatch(/sign(ing)? in/i)
      expect(html).not.toMatch(/password/i)
    })

    it('does not name counseling or a panic, which the preview could show to whoever she fled', async () => {
      const { html } = await send('STEP_UP')
      expect(html).not.toMatch(/counsel|conversation|panic|safety|crisis|chat/i)
    })

    it('produces a different body for each purpose', async () => {
      const login = await send('LOGIN')
      const stepUp = await send('STEP_UP')
      expect(stepUp.html).not.toBe(login.html)
    })

    it.each(['LOGIN', 'STEP_UP'] as const)('never puts the %s code in the subject', async (purpose) => {
      const { subject } = await send(purpose)
      expect(subject).not.toContain('654321')
      expect(subject).toBe('Your MyVow verification code')
    })

    it.each(['LOGIN', 'STEP_UP'] as const)('keeps the never-ask line for %s', async (purpose) => {
      const { html } = await send(purpose)
      expect(html).toContain('MyVow will never ask you for this code.')
      expect(html).toContain('654321')
      expect(html).toContain('expires in 5 minutes')
    })
  })
})
