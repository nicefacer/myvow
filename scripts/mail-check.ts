/**
 * Does outgoing mail actually work?
 *
 *   npm run mail:check -- you@yourdomain.com
 *
 * This exists because a failed sign-in cannot tell you whether the mail
 * settings are wrong, the provider refused the message, or the auth flow
 * broke. It sends one real verification-code email through
 * `sendVerificationCodeEmail`, the same function every sign-in uses, so a pass
 * means the production path works rather than merely that a socket opened.
 *
 * The code in the test message is 000000, which is not a real credential and
 * cannot be redeemed: nothing is written to the auth_codes table, so there is
 * no live row for it to match.
 *
 * Settings are reported as present or missing, never by value, so this is safe
 * to run with someone watching and safe to paste into a bug report.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import './load-env'

/** Everything src/lib/email.ts reads, in the order it matters. */
const SETTINGS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM'] as const

function reportSettings(): void {
  console.log('Mail settings:')
  for (const key of SETTINGS) {
    const raw = process.env[key]
    const present = typeof raw === 'string' && raw.trim() !== ''
    // SMTP_PORT and SMTP_HOST are not secrets and are the two most commonly
    // mistyped, so they are worth showing. The rest are reported as set only.
    const shown =
      present && (key === 'SMTP_HOST' || key === 'SMTP_PORT') ? ` (${raw!.trim()})` : ''
    console.log(`  ${present ? 'set    ' : 'MISSING'}  ${key}${shown}`)
  }
  console.log('')
}

async function main(): Promise<void> {
  const to = process.argv[2]?.trim()
  if (!to || !to.includes('@')) {
    console.error('Usage: npm run mail:check -- you@yourdomain.com')
    console.error('')
    console.error('Send to an address you can actually open. For a first run on a new')
    console.error('provider, use an address on the same domain you verified.')
    process.exitCode = 1
    return
  }

  reportSettings()

  if (!process.env.SMTP_HOST?.trim()) {
    console.error('SMTP_HOST is not set, so no mail can be sent.')
    console.error('')
    console.error('Verification codes refuse to send rather than report a delivery that')
    console.error('never happened, which is why sign-in shows "We could not send your')
    console.error('code just now". Set the mail settings in .env and restart.')
    console.error('')
    console.error('For local development without a mail server, set AUTH_CODE_DEV_ECHO=1')
    console.error('instead and the code prints to the dev server console.')
    process.exitCode = 1
    return
  }

  // Imported late and by alias: load-env must populate process.env before
  // src/lib/email.ts is evaluated, because it builds its nodemailer transport
  // at module load time from these variables. An import at the top of this
  // file would capture them before .env had been read.
  const { sendVerificationCodeEmail } = await import('@/lib/email')

  console.log(`Sending a verification-code email to ${to} ...`)
  try {
    await sendVerificationCodeEmail({ to, code: '000000', minutes: 5, purpose: 'LOGIN' })
  } catch (err) {
    console.error('')
    console.error('The provider refused the message. Its own words:')
    console.error('')
    console.error(err instanceof Error ? err.message : err)
    console.error('')
    console.error('Common causes, in the order they usually turn out to be:')
    console.error('  - the From address is on a domain the provider has not verified')
    console.error('  - the username or password is wrong (Postmark wants its Server API')
    console.error('    token as BOTH the username and the password)')
    console.error('  - the account is still awaiting provider approval')
    console.error('  - the port is blocked; try 2525 if 587 times out')
    process.exitCode = 1
    return
  }

  console.log('')
  console.log('The provider accepted the message.')
  console.log('')
  console.log('That is not the same as it arriving. Open the inbox now, and check the')
  console.log('spam folder too. A code that lands in spam is a sign-in nobody can')
  console.log('complete, and without SPF, DKIM and DMARC on the sending domain that is')
  console.log('where it goes.')
}

main().catch((err) => {
  console.error('mail:check failed unexpectedly')
  console.error(err)
  process.exitCode = 1
})
