import nodemailer from 'nodemailer'
import { mailtrapClient, mailtrapEnabled, senderFor, type MailStream } from '@/lib/mailtrap'

/**
 * True while Jest is running. Set by Jest itself in every worker, so it cannot
 * be undone by env loading -- which matters, because next/jest loads .env
 * AFTER jest.setup.ts and put SMTP_HOST back when the setup file deleted it.
 */
const IN_TEST = Boolean(process.env.JEST_WORKER_ID)

/**
 * A TEST RUN NEVER REACHES THE NETWORK. On a developer machine with mail
 * configured -- which this one is, see npm run mail:check -- every
 * notification a test produced was opening a real SMTP connection and
 * delivering to whatever address the fixture invented. It also cost about a
 * second each: four admins in the test database made notifyAdmins take 4.2s,
 * which is what pushed the contact-form, testimonial, group-application,
 * admin-broadcast and promotion-request suites past their timeout and produced
 * a set of failures that moved between runs and looked like broken code.
 *
 * nodemailer's jsonTransport is the fix rather than a short-circuit in
 * sendEmail: it serialises the message in process and sends nothing, so the
 * mail is still COMPOSED and still handed to a transport. That is what a suite
 * mocking nodemailer asserts on, and a short-circuit silently took it away --
 * auth-code-email expects the verification code to reach sendMail, and it is
 * the last mail on the platform that may never be got wrong.
 */
const transporter = IN_TEST
  ? nodemailer.createTransport({ jsonTransport: true })
  : nodemailer.createTransport({
      host: process.env.SMTP_HOST ?? 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    })

/**
 * The default sender.
 *
 * A function rather than a module constant, so it is read when a message is
 * composed and not when this module is first imported. A constant was read
 * before the environment had finished being arranged -- which is the normal
 * order in Jest, where next/jest loads .env after jest.setup.ts -- so a test
 * that set EMAIL_FROM never saw it take effect, and any runtime that
 * configures the variable late sent as the hardcoded fallback without saying
 * so. Matches from() in src/lib/chatrestore/email.ts, which is a function for
 * the same reason.
 */
function defaultFrom(): string {
  return process.env.EMAIL_FROM?.trim() || 'MyVow <noreply@localhost>'
}

/**
 * One transport, many senders.
 *
 * `from` is an override, not a second configuration: ChatRestore's account
 * mail goes out under its own name (src/lib/chatrestore/email.ts) while still
 * being composed and handed to the transport above, so the test-run guarantee
 * at the top of this file -- a suite never reaches the network, but the mail is
 * still COMPOSED -- holds for both brands rather than only for this one.
 *
 * Exported for that module alone. Everything addressed to a MyVow member keeps
 * using the helpers below, which pass no `from` and so send as MyVow.
 */
export async function sendEmail({
  to,
  subject,
  html,
  text,
  from,
  replyTo,
  category,
  stream = 'transactional',
}: {
  to: string
  subject: string
  html: string
  /** Plain-text alternative. Optional; Mailtrap and SMTP both send HTML alone. */
  text?: string
  from?: string
  replyTo?: string
  /** Groups the message in Mailtrap's logs and stats, e.g. "Verification code". */
  category?: string
  /** 'bulk' for announcements and newsletters -- see src/lib/mailtrap.ts. */
  stream?: MailStream
}) {
  // Tests first, and unconditionally: a suite composes mail through the
  // in-process transport above and never reaches Mailtrap or SMTP, whatever
  // the developer's .env holds.
  if (!IN_TEST) {
    const client = mailtrapClient(stream)
    if (client) {
      await client.send({
        from: senderFor(stream, from ?? defaultFrom()),
        to: [{ email: to }],
        subject,
        html,
        ...(text ? { text } : {}),
        ...(replyTo ? { reply_to: { email: replyTo } } : {}),
        category: category ?? (stream === 'bulk' ? 'Announcement' : 'Transactional'),
      })
      return
    }
  }

  if (!process.env.SMTP_HOST) {
    console.log(`[Email] Would send to ${to}: ${subject}`)
    return
  }
  await transporter.sendMail({ from: from ?? defaultFrom(), to, subject, html, text, replyTo })
}

/**
 * Whether anything can actually deliver mail: Mailtrap, or SMTP.
 *
 * The verification-code senders refuse rather than report a delivery that
 * never happened; they used to ask about SMTP_HOST alone, which would have
 * refused every sign-in code on a Mailtrap-only deployment. Inside a test run
 * Mailtrap is never used, so only SMTP_HOST counts there -- which keeps the
 * suites that exercise the refusal meaningful.
 */
export function mailDeliveryConfigured(): boolean {
  if (IN_TEST) return Boolean(process.env.SMTP_HOST)
  return mailtrapEnabled() || Boolean(process.env.SMTP_HOST)
}

export async function sendPaymentConfirmation({
  to,
  name,
  period,
  gross,
  net,
  deductions,
}: {
  to: string
  name: string
  period: string
  gross: number | any
  net: number | any
  deductions: any
}) {
  await sendEmail({
    to,
    subject: `Salary Payment Confirmation - ${period}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #1e3a8a; padding: 30px; color: white; text-align: center;">
          <h1 style="margin:0;">MyVow Payroll</h1>
        </div>
        <div style="padding: 30px;">
          <h2>Hello ${name},</h2>
          <p>Your salary for the period <strong>${period}</strong> has been processed.</p>
          <div style="background: #f0f9ff; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <table style="width: 100%;">
              <tr><td style="padding: 5px 0;">Gross Salary:</td><td style="text-align: right; font-weight: bold;">$${Number(gross).toFixed(2)}</td></tr>
              <tr><td style="padding: 5px 0;">Deductions:</td><td style="text-align: right; color: red;">-$${Object.values(deductions as Record<string, number>).reduce((a: number, b: number) => a + b, 0).toFixed(2)}</td></tr>
              <tr style="border-top: 2px solid #ccc;"><td style="padding: 10px 0; font-weight: bold;">Net Pay:</td><td style="text-align: right; font-weight: bold; font-size: 18px; color: green;">$${Number(net).toFixed(2)}</td></tr>
            </table>
          </div>
        </div>
      </div>
    `,
  })
}

export async function sendEventReminder({
  to,
  name,
  eventTitle,
  eventDate,
  location,
}: {
  to: string
  name: string
  eventTitle: string
  eventDate: string
  location: string
}) {
  await sendEmail({
    to,
    subject: `Reminder: ${eventTitle} - MyVow`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: linear-gradient(135deg, #d97706, #2563eb); padding: 30px; color: white; text-align: center;">
          <h1 style="margin:0;">Event Reminder</h1>
        </div>
        <div style="padding: 30px;">
          <h2>Hi ${name},</h2>
          <p>This is a friendly reminder about your upcoming event:</p>
          <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #d97706;">
            <h3 style="margin-top: 0;">${eventTitle}</h3>
            <p><strong>Date:</strong> ${eventDate}</p>
            <p><strong>Location:</strong> ${location}</p>
          </div>
          <p>We look forward to seeing you there!</p>
        </div>
      </div>
    `,
  })
}

export async function sendWelcomeEmail({ to, name }: { to: string; name: string }) {
  await sendEmail({
    to,
    subject: 'Welcome to MyVow — Restoring Homes Through Faith',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: linear-gradient(135deg, #d97706, #2563eb); padding: 30px; color: white; text-align: center;">
          <h1 style="margin:0;">Welcome to MyVow!</h1>
        </div>
        <div style="padding: 30px;">
          <h2>Hello ${name},</h2>
          <p>Thank you for joining the MyVow community. We are dedicated to restoring broken homes through the power of God&#39;s Word.</p>
          <p>Here at MyVow, you can:</p>
          <ul>
            <li>Access faith-based marriage resources</li>
            <li>Attend workshops and events</li>
            <li>Talk with ChatRestore any time, day or night</li>
            <li>Volunteer your time and talents</li>
          </ul>
          <a href="${process.env.NEXT_PUBLIC_SITE_URL}" style="display: inline-block; background: #d97706; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; margin-top: 15px;">Visit MyVow.org</a>
        </div>
      </div>
    `,
  })
}

export async function sendSpouseInviteEmail({
  to,
  inviterName,
  inviteLink,
}: {
  to: string
  inviterName: string
  inviteLink: string
}) {
  await sendEmail({
    to,
    subject: `${inviterName} has invited you to join Matrimony+`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: linear-gradient(135deg, #1e3a8a, #d97706); padding: 30px; color: white; text-align: center; border-radius: 8px 8px 0 0;">
          <h1 style="margin:0;">Matrimony+</h1>
          <p style="margin:5px 0 0; opacity: 0.9;">By MyVow</p>
        </div>
        <div style="padding: 30px; background: #ffffff; border: 1px solid #eaeaea; border-top: none; border-radius: 0 0 8px 8px;">
          <h2 style="color: #1e3a8a; margin-top: 0;">You're Invited!</h2>
          <p style="font-size: 16px; color: #333; line-height: 1.6;">
            <strong>${inviterName}</strong> has invited you to join them on <strong>Matrimony+</strong>, a safe space to grow your marriage through faith, guided exercises, and professional Christian coaching.
          </p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${inviteLink}" style="display: inline-block; background-color: #d97706; color: white; padding: 14px 32px; text-decoration: none; border-radius: 50px; font-weight: bold; font-size: 16px;">Accept Invitation</a>
          </div>
          <p style="font-size: 14px; color: #666; text-align: center; margin-top: 30px;">
            If you did not expect this invitation, you can safely ignore this email.
          </p>
        </div>
      </div>
    `,
  })
}

/* ---------------------------------------------------------------------------
   Account security emails — verification + password reset.
   Both build their links from NEXT_PUBLIC_SITE_URL; no secrets are embedded.
   --------------------------------------------------------------------------- */

const BRAND_HEADER = `
  <div style="background: linear-gradient(135deg, #660033, #E673AC); padding: 30px; color: white; text-align: center;">
    <h1 style="margin:0; letter-spacing: 0.5px;">MyVow</h1>
    <p style="margin:5px 0 0; opacity: 0.85;">Restoring homes, one vow at a time</p>
  </div>`

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
}

export async function sendVerificationEmail({
  to,
  name,
  token,
}: {
  to: string
  name: string
  token: string
}) {
  const link = `${siteUrl()}/verify-email?token=${encodeURIComponent(token)}`

  await sendEmail({
    to,
    subject: 'Confirm your email address - MyVow',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${BRAND_HEADER}
        <div style="padding: 30px; background: #fffafd;">
          <h2 style="color:#660033;">Welcome, ${name}</h2>
          <p>One last step: confirm this email address so we know we can reach you.</p>
          <p style="margin: 28px 0;">
            <a href="${link}" style="display:inline-block; background:#660033; color:#ffffff; padding:14px 32px; text-decoration:none; border-radius:8px; font-weight:bold;">Confirm my email</a>
          </p>
          <p style="font-size:13px; color:#666;">This link expires in 24 hours. If the button does not work, paste this into your browser:</p>
          <p style="font-size:12px; color:#999; word-break:break-all;">${link}</p>
          <p style="font-size:13px; color:#666;">If you did not create a MyVow account, you can ignore this email.</p>
        </div>
      </div>
    `,
  })
}

export async function sendPasswordResetEmail({
  to,
  name,
  token,
}: {
  to: string
  name: string
  token: string
}) {
  const link = `${siteUrl()}/reset-password?token=${encodeURIComponent(token)}`

  await sendEmail({
    to,
    subject: 'Reset your MyVow password',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${BRAND_HEADER}
        <div style="padding: 30px; background: #fffafd;">
          <h2 style="color:#660033;">Password reset</h2>
          <p>Hello ${name}, we received a request to reset your MyVow password.</p>
          <p style="margin: 28px 0;">
            <a href="${link}" style="display:inline-block; background:#660033; color:#ffffff; padding:14px 32px; text-decoration:none; border-radius:8px; font-weight:bold;">Choose a new password</a>
          </p>
          <p style="font-size:13px; color:#666;">This link expires in 1 hour and can only be used once.</p>
          <p style="font-size:12px; color:#999; word-break:break-all;">${link}</p>
          <p style="font-size:13px; color:#666;"><strong>Did not request this?</strong> Ignore this email — your password stays unchanged.</p>
        </div>
      </div>
    `,
  })
}

/* ---------------------------------------------------------------------------
   Slice 14: referral onboarding -- tells the inviter their invite converted.
   Sent from src/lib/friends/referral-onboarding.ts (best-effort; a failure
   here never blocks registration).
   --------------------------------------------------------------------------- */

export async function sendReferralJoinedEmail({
  to,
  inviterName,
  joinerName,
}: {
  to: string
  inviterName: string
  joinerName: string
}) {
  await sendEmail({
    to,
    subject: `${joinerName} joined MyVow through your invite`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${BRAND_HEADER}
        <div style="padding: 30px; background: #fffafd;">
          <h2 style="color:#660033;">Hi ${inviterName},</h2>
          <p><strong>${joinerName}</strong> just joined MyVow using your invite link. You two are now connected as friends.</p>
          <p style="margin: 28px 0;">
            <a href="${siteUrl()}" style="display:inline-block; background:#660033; color:#ffffff; padding:14px 32px; text-decoration:none; border-radius:8px; font-weight:bold;">Open MyVow</a>
          </p>
          <p style="font-size:13px; color:#666;">Thanks for helping grow the MyVow community.</p>
        </div>
      </div>
    `,
  })
}

/* ---------------------------------------------------------------------------
   Generic notification email -- the email channel of notify()
   (src/lib/notifications/notify.ts). Title/message are escaped; the link is
   resolved against the site URL when relative.
   --------------------------------------------------------------------------- */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export async function sendNotificationEmail({
  to,
  title,
  message,
  link,
  category,
}: {
  to: string
  title: string
  message: string
  link?: string | null
  /** The notification category, e.g. 'announcements'. Labels the mail in Mailtrap. */
  category?: string
}) {
  const href = link ? (/^https?:\/\//i.test(link) ? link : `${siteUrl()}${link.startsWith('/') ? '' : '/'}${link}`) : null

  await sendEmail({
    to,
    // Announcements are platform news sent to many members at once, which is
    // what Mailtrap means by promotional mail: they go on the bulk stream,
    // where Mailtrap adds the unsubscribe headers and footer. Everything else
    // a notification carries is about the member's own account.
    stream: category === 'announcements' ? 'bulk' : 'transactional',
    category: category ? `Notification: ${category}` : 'Notification',
    subject: `${title} - MyVow`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${BRAND_HEADER}
        <div style="padding: 30px; background: #fffafd;">
          <h2 style="color:#660033;">${escapeHtml(title)}</h2>
          <p>${escapeHtml(message)}</p>
          ${
            href
              ? `<p style="margin: 28px 0;">
            <a href="${escapeHtml(href)}" style="display:inline-block; background:#660033; color:#ffffff; padding:14px 32px; text-decoration:none; border-radius:8px; font-weight:bold;">Open in MyVow</a>
          </p>`
              : ''
          }
          <p style="font-size:13px; color:#666;">You can change which emails you receive in your MyVow settings.</p>
        </div>
      </div>
    `,
  })
}

/**
 * The verification code itself.
 *
 * Deliberately plain: a code, how long it lasts, and the one sentence that
 * stops a phishing success -- that nobody from MyVow will ever ask for it.
 * No link, because a code mail that contains a link teaches the member that a
 * code mail contains a link, and the next one will not be ours.
 *
 * The words depend on why the code was asked for. A LOGIN code finishes a
 * sign-in. A STEP_UP code re-confirms a member who is already signed in before
 * a closed counseling conversation reopens -- one she shut with the panic
 * control, or the safety pipeline locked. Telling her about signing in, and to
 * change her password, in that moment would be wrong and alarming. So her mail
 * says only that this continues where she left off: it names neither
 * counseling nor panic, because the preview may be read by whoever she closed
 * the screen against.
 *
 * Both keep the sentence that MyVow will never ask for the code, and both keep
 * the subject generic and the code out of it.
 */
const CODE_EMAIL_WORDING = {
  LOGIN: {
    intro: 'Enter this code to finish signing in.',
    expired: 'If it has expired, sign in again and we will send a new one.',
    notYou: 'If you did not try to sign in, you can ignore this message -- and please change your password.',
  },
  STEP_UP: {
    intro: 'Enter this code to continue where you left off.',
    expired: 'If it has expired, go back to where you were and ask for a new one.',
    notYou: 'If you did not ask for this code, you can ignore this message.',
  },
} as const

export async function sendVerificationCodeEmail({
  to,
  code,
  minutes,
  purpose = 'LOGIN',
}: {
  to: string
  code: string
  minutes: number
  purpose?: 'LOGIN' | 'STEP_UP'
}) {
  const wording = CODE_EMAIL_WORDING[purpose]
  // sendEmail returns quietly when no mail service is configured. For every
  // other mail that is a harmless dev convenience; for a code it would report a
  // delivery that never happened, so refuse here instead.
  if (!mailDeliveryConfigured()) {
    throw new Error('No mail service is configured (MAILTRAP_API_TOKEN or SMTP_HOST)')
  }
  // The subject is generic on purpose: sendEmail logs subjects, and the code
  // must appear only in the message body.
  await sendEmail({
    to,
    subject: 'Your MyVow verification code',
    html: `
      <div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px">
        <h1 style="font-size:18px;color:#3b1f3f;margin:0 0 16px">Your verification code</h1>
        <p style="font-size:15px;color:#444;margin:0 0 20px">${wording.intro}</p>
        <p style="font-size:34px;letter-spacing:8px;font-weight:700;color:#3b1f3f;margin:0 0 20px">${escapeHtml(code)}</p>
        <p style="font-size:14px;color:#666;margin:0 0 16px">It expires in ${minutes} minutes. ${wording.expired}</p>
        <p style="font-size:13px;color:#888;margin:0">MyVow will never ask you for this code. ${wording.notYou}</p>
      </div>
    `,
  })
}

/**
 * The double opt-in mail for the newsletter: one link, which proves the person
 * reading it owns the address before it joins a marketing list. Transactional,
 * not bulk -- it is sent because this person asked, and it must arrive even if
 * the address once unsubscribed from the newsletter itself.
 */
export async function sendNewsletterConfirmationEmail({ to, confirmUrl }: { to: string; confirmUrl: string }) {
  await sendEmail({
    to,
    subject: 'Confirm your MyVow updates subscription',
    category: 'Newsletter confirmation',
    text: `Someone -- hopefully you -- asked to receive MyVow updates at this address.\n\nConfirm here: ${confirmUrl}\n\nIf it was not you, ignore this email and nothing will happen.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${BRAND_HEADER}
        <div style="padding: 30px; background: #fffafd;">
          <h2 style="color:#660033;">Please confirm your subscription</h2>
          <p>Someone -- hopefully you -- asked to receive MyVow updates on our programs, events and stories of restoration at this address.</p>
          <p style="margin: 28px 0;">
            <a href="${escapeHtml(confirmUrl)}" style="display:inline-block; background:#660033; color:#ffffff; padding:14px 32px; text-decoration:none; border-radius:8px; font-weight:bold;">Yes, subscribe me</a>
          </p>
          <p style="font-size:13px; color:#666;">If it was not you, ignore this email and nothing will happen. You can unsubscribe from any update with one click.</p>
        </div>
      </div>
    `,
  })
}
