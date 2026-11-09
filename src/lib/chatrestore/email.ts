/**
 * ChatRestore's own account mail.
 *
 * ChatRestore is bought, priced and used on its own host. Someone who signed
 * up at chatrestore.<host> has not joined the MyVow membership and may never
 * have heard of it, so the mail that confirms their address must not arrive
 * wearing another product's name, and its links must not leave their own site.
 *
 * That second half is the bug this module exists for. The MyVow templates in
 * src/lib/email.ts build every link from NEXT_PUBLIC_SITE_URL -- the main site
 * -- so a ChatRestore sign-up was sent a MyVow-branded confirmation whose
 * button dropped them on the members area of localhost:3000, a product they
 * had not asked for, with no way back to the workspace they were trying to
 * reach. Here every link is absolute against chatrestoreSiteUrl(), so
 * confirming an address lands in /app on the host they started from.
 *
 * What is NOT separate is the identity. One email is one person across the
 * platform -- a MyVow member already reaches ChatRestore from their dashboard
 * and never signs out to do it. These templates change the envelope and the
 * destination, never the account behind them.
 *
 * Plain ASCII only, like the rest of this repository.
 */

import { mailDeliveryConfigured, sendEmail } from '@/lib/email'
import { chatrestoreSiteHref } from '@/lib/site-urls'

/**
 * The sender. CHATRESTORE_EMAIL_FROM when set, so ChatRestore can post from
 * its own address once its domain is verified; EMAIL_FROM is the fallback, and
 * a readable default keeps dev from sending as nobody.
 *
 * Deliberately a function rather than a module constant: a constant is read at
 * import time, which in Jest is before the setup file has finished arranging
 * the environment, so a test that sets the variable would never see it take
 * effect.
 */
function from(): string {
  return (
    process.env.CHATRESTORE_EMAIL_FROM?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    'ChatRestore <noreply@localhost>'
  )
}

/**
 * Anything that reaches these templates from a request body is escaped before
 * it is interpolated.
 *
 * `name` is whatever was typed into the sign-up form, so without this a
 * registration can put markup -- including an anchor -- into a message that
 * arrives from ChatRestore's own verified address. The code is digits by
 * construction and escaped anyway, because "it cannot contain markup today" is
 * the assumption that stops being true quietly.
 */
function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * The dark header the workspace itself wears (#171717 / #212121 with the rose
 * accent on the second half of the name), so the mail and the product it is
 * about look like one thing.
 */
const HEADER = `
  <div style="background:#171717; padding:28px 30px; text-align:center;">
    <h1 style="margin:0; font-size:22px; letter-spacing:0.2px; color:#ffffff; font-weight:600;">Chat<span style="color:#E673AC;">Restore</span></h1>
    <p style="margin:6px 0 0; font-size:13px; color:#b4b4b4;">The scripture-anchored restoration model</p>
  </div>`

/** Shell shared by every message below, so one change restyles all of them. */
function wrap(body: string): string {
  return `
    <div style="font-family:system-ui,-apple-system,Arial,sans-serif; max-width:600px; margin:0 auto; background:#ffffff;">
      ${HEADER}
      <div style="padding:30px; background:#fafafa; color:#1f1f1f;">
        ${body}
      </div>
      <div style="padding:18px 30px; background:#171717; color:#8f8f8f; font-size:12px; text-align:center;">
        <p style="margin:0;">You are receiving this because an account was created at ChatRestore.</p>
      </div>
    </div>`
}

/** The one call-to-action style, dark to match the workspace. */
function button(href: string, label: string): string {
  return `<p style="margin:28px 0;">
    <a href="${href}" style="display:inline-block; background:#171717; color:#ffffff; padding:14px 32px; text-decoration:none; border-radius:8px; font-weight:600;">${label}</a>
  </p>`
}

/**
 * Confirm an address, with the link pointing back at ChatRestore's own host.
 *
 * /verify-email is a shared path in the middleware (SHARED_PATHS), so it is
 * served unchanged on chatrestore.<host> -- the token is consumed by the same
 * endpoint either way, and only the host it is opened on differs. That host is
 * what the page then uses to decide where "sign in" goes, which is how someone
 * who started here finishes in /app rather than in the members area.
 */
export async function sendChatRestoreVerificationEmail({
  to,
  name,
  token,
}: {
  to: string
  name: string
  token: string
}) {
  const link = chatrestoreSiteHref(`/verify-email?token=${encodeURIComponent(token)}`)
  const greeting = name ? `Welcome, ${esc(name)}` : 'Welcome'

  await sendEmail({
    to,
    from: from(),
    subject: 'Confirm your email address - ChatRestore',
    html: wrap(`
      <h2 style="margin:0 0 12px; font-size:20px; color:#171717;">${greeting}</h2>
      <p style="margin:0; font-size:15px; line-height:1.6; color:#3f3f3f;">One last step: confirm this address so we know we can reach you. Then your workspace is open.</p>
      ${button(link, 'Confirm my email')}
      <p style="font-size:13px; color:#666; margin:0 0 6px;">This link expires in 24 hours. If the button does not work, paste this into your browser:</p>
      <p style="font-size:12px; color:#999; word-break:break-all; margin:0 0 18px;">${link}</p>
      <p style="font-size:13px; color:#666; margin:0;">If you did not create a ChatRestore account, you can ignore this email.</p>
    `),
  })
}

/**
 * The welcome note. A nicety, not a gate -- the verification mail above is what
 * actually opens the account -- so it says what the product is and points at
 * the workspace, and asks for nothing.
 *
 * It describes ChatRestore and nothing else. The MyVow welcome lists workshops,
 * volunteering and faith resources, which is a fair description of the
 * membership and a baffling one to send someone who came for a model.
 */
export async function sendChatRestoreWelcomeEmail({ to, name }: { to: string; name: string }) {
  const link = chatrestoreSiteHref('/app')
  const greeting = name ? `Hello ${esc(name)},` : 'Hello,'

  await sendEmail({
    to,
    from: from(),
    subject: 'Welcome to ChatRestore',
    html: wrap(`
      <h2 style="margin:0 0 12px; font-size:20px; color:#171717;">${greeting}</h2>
      <p style="margin:0 0 16px; font-size:15px; line-height:1.6; color:#3f3f3f;">Your ChatRestore account is being set up. Once you have confirmed your email address, this is what is waiting:</p>
      <ul style="margin:0 0 4px; padding-left:20px; font-size:15px; line-height:1.8; color:#3f3f3f;">
        <li><strong>Restore</strong>, a model trained for marriage counselling rather than a general assistant with a verse bolted on.</li>
        <li>A safety layer that runs before the model answers, so abuse, self-harm and immediate danger are caught first.</li>
        <li>Scripture that is checked against the text before you are shown it.</li>
        <li>A trained counsellor, one click away, whenever the model is not enough.</li>
      </ul>
      <p style="margin:16px 0 0; font-size:15px; line-height:1.6; color:#3f3f3f;">Starting is free, and crisis escalation is never behind a paywall.</p>
      ${button(link, 'Open ChatRestore')}
    `),
  })
}

/**
 * Password reset, landing on ChatRestore's own /reset-password. Shared path
 * again, so the token is consumed by the same endpoint; what changes is that
 * the member is never bounced onto a host they did not come from.
 */
export async function sendChatRestorePasswordResetEmail({
  to,
  name,
  token,
}: {
  to: string
  name: string
  token: string
}) {
  const link = chatrestoreSiteHref(`/reset-password?token=${encodeURIComponent(token)}`)
  const greeting = name ? `Hello ${esc(name)},` : 'Hello,'

  await sendEmail({
    to,
    from: from(),
    subject: 'Reset your ChatRestore password',
    html: wrap(`
      <h2 style="margin:0 0 12px; font-size:20px; color:#171717;">Password reset</h2>
      <p style="margin:0; font-size:15px; line-height:1.6; color:#3f3f3f;">${greeting} we received a request to reset your ChatRestore password.</p>
      ${button(link, 'Choose a new password')}
      <p style="font-size:13px; color:#666; margin:0 0 6px;">This link expires in one hour. If the button does not work, paste this into your browser:</p>
      <p style="font-size:12px; color:#999; word-break:break-all; margin:0 0 18px;">${link}</p>
      <p style="font-size:13px; color:#666; margin:0;">If you did not ask for this, you can ignore this email and your password stays as it is.</p>
    `),
  })
}

/**
 * Wording for the code mail, kept to the same two purposes as the MyVow one
 * (src/lib/email.ts) and for the same reasons: a LOGIN code finishes a
 * sign-in, and a STEP_UP code re-opens counseling the member themselves closed
 * -- so it names neither counseling nor panic, because the preview may be read
 * by whoever she closed the screen against.
 */
const CODE_WORDING = {
  LOGIN: {
    intro: 'Enter this code to finish signing in.',
    expired: 'If it has expired, sign in again and we will send a new one.',
    notYou:
      'If you did not try to sign in, you can ignore this message -- and please change your password.',
  },
  STEP_UP: {
    intro: 'Enter this code to continue where you left off.',
    expired: 'If it has expired, go back to where you were and ask for a new one.',
    notYou: 'If you did not ask for this code, you can ignore this message.',
  },
} as const

/**
 * The verification code, under ChatRestore's name.
 *
 * Carries no link, no header image and no footer, exactly like its MyVow
 * counterpart: a code mail that contains a link teaches the reader that a code
 * mail contains a link, and the next one will not be ours. The sentence that
 * ChatRestore will never ask for the code is the one line that stops a
 * phishing attempt from working, so it stays in every variant.
 *
 * Throws when no mail service is configured rather than returning quietly.
 * sendEmail no-ops without one, which for a newsletter is a harmless dev
 * convenience and for a code is a reported delivery that never happened --
 * leaving someone watching a five-minute countdown for a message nobody sent.
 */
export async function sendChatRestoreVerificationCodeEmail({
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
  const wording = CODE_WORDING[purpose]
  if (!mailDeliveryConfigured()) {
    throw new Error('No mail service is configured (MAILTRAP_API_TOKEN or SMTP_HOST)')
  }
  // Generic subject on purpose: sendEmail logs subjects, and the code must
  // appear in the body and nowhere else.
  await sendEmail({
    to,
    from: from(),
    subject: 'Your ChatRestore verification code',
    html: `
      <div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px">
        <h1 style="font-size:18px;color:#171717;margin:0 0 16px">Your verification code</h1>
        <p style="font-size:15px;color:#444;margin:0 0 20px">${wording.intro}</p>
        <p style="font-size:34px;letter-spacing:8px;font-weight:700;color:#171717;margin:0 0 20px">${esc(code)}</p>
        <p style="font-size:14px;color:#666;margin:0 0 16px">It expires in ${minutes} minutes. ${wording.expired}</p>
        <p style="font-size:13px;color:#888;margin:0">ChatRestore will never ask you for this code. ${wording.notYou}</p>
      </div>
    `,
  })
}
