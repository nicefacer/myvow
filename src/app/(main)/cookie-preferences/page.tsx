import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { CookieChoiceControls } from '@/components/legal/CookieChoiceControls'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'
import { SCOPE_COOKIES } from '@/lib/access-grants'
import { TRUSTED_DEVICE_COOKIE, trustEnabled, trustWindowDays } from '@/lib/trusted-device'
import { TableScroll } from '@/components/ui/table-scroll'

/**
 * The cookie page, with exactly one switch on it.
 *
 * A "Cookie Preferences" page normally means a consent manager with a panel of
 * categories. Building that here would have meant building a lie: this
 * application sets no analytics, advertising or cross-site tracking cookie, so
 * most of those toggles would have had nothing behind them, and a toggle that
 * does nothing is worse than no toggle -- the reader believes they have
 * exercised a choice.
 *
 * There is, however, one genuinely optional cookie: the trusted-device cookie
 * that lets sign-in skip the emailed code. So the control here governs that
 * one, and it is wired rather than decorative -- declining makes LoginForm stop
 * offering the box that mints it (src/lib/cookie-consent.ts). The same question
 * is asked by the dialog on first visit.
 *
 * The rest of the page is the inventory: every cookie the application actually
 * sets, read from the modules that set them, so it cannot drift from the code
 * the way the Privacy Policy's old reCAPTCHA line had.
 *
 * Dynamic because the trusted-device window is an environment variable
 * (AUTH_TRUSTED_DEVICE_DAYS, and `0` switches device trust off entirely). A
 * statically rendered page would keep publishing the window that happened to
 * be configured at build time, and would offer a choice that is switched off.
 */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/cookie-preferences') },
  title: 'Cookie Preferences · MyVow',
  description:
    'Every cookie MyVow sets, why it is set, how long it lasts, and the controls you actually have over it. We run no analytics, advertising or cross-site tracking cookies.',
}

export default function CookiePreferencesPage() {
  const deviceTrustOn = trustEnabled()
  const deviceDays = trustWindowDays()

  return (
    <LegalPage
      selfHref="/cookie-preferences"
      usesEntityDetails={false}
      title="Cookie Preferences"
      subtitle="One cookie here is optional, and this page is where you accept or decline it. Everything else we set is required to sign you in. There is no third category, because we run no trackers at all."
    >
      <h2 id="what-you-can-choose">1. What there is to decide</h2>
      <p>
        A consent dialog normally offers you three or four categories to sort through. This one
        offers a single decision, because that is all that honestly exists here.
      </p>
      <p>
        <strong>What you cannot refuse.</strong> A handful of cookies without which the site cannot
        sign you in or protect the form you are submitting. Those are{' '}
        <strong>strictly necessary</strong>, they are exempt from consent requirements, and
        refusing them does not leave you with a degraded site &mdash; it leaves you unable to sign
        in at all. Section 2 names every one of them.
      </p>
      <p>
        <strong>What you can refuse.</strong> One cookie, which remembers this device so that
        signing in does not email you a code every time. Section 3 explains exactly what it is and
        how it is built. The control below is the decision, and declining is honoured by the sign-in
        form itself: the box that would set the cookie is not offered to you at all.
      </p>
      <p>
        <strong>What does not exist.</strong> Analytics, advertising and cross-site tracking
        cookies. Not a reduced set &mdash; none. We run no advertising trackers, we build no
        advertising profiles, and we do not share anything for cross-context behavioural
        advertising. That is why this page has one control rather than a panel of them: the other
        switches would have had nothing behind them, and a switch that changes nothing is worse than
        no switch, because you would believe you had exercised a choice.
      </p>

      <CookieChoiceControls />

      <p>
        The same question is put to you in a dialog the first time you arrive, and your answer is
        recorded per browser. If you have not answered it, we treat that as a decline.
      </p>

      <h2 id="necessary">2. Strictly necessary cookies</h2>
      <p>
        Set when you sign in, or when you submit a form that needs protecting. All are
        <code> HttpOnly</code> where the browser never needs to read them, and are marked{' '}
        <code>Secure</code> over HTTPS.
      </p>
      <TableScroll label="Table"><table>
        <thead>
          <tr>
            <th>Cookie</th>
            <th>What it does</th>
            <th>How long it lasts</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>next-auth.session-token</code>
            </td>
            <td>
              Keeps you signed in and carries your verification state. Prefixed{' '}
              <code>__Secure-</code> over HTTPS.
            </td>
            <td>The browser session, or 30 days if you chose &ldquo;remember me&rdquo;</td>
          </tr>
          <tr>
            <td>
              <code>next-auth.csrf-token</code>
            </td>
            <td>
              Protects sign-in and form submissions against cross-site request forgery. Prefixed{' '}
              <code>__Host-</code> over HTTPS.
            </td>
            <td>The browser session</td>
          </tr>
          <tr>
            <td>
              <code>next-auth.callback-url</code>
            </td>
            <td>Returns you to the page you were heading for after you sign in</td>
            <td>The browser session</td>
          </tr>
          <tr>
            <td>
              <code>{SCOPE_COOKIES.ROADMAP.name}</code>,{' '}
              <code>{SCOPE_COOKIES.MILESTONES.name}</code>
            </td>
            <td>
              Remembers that you unlocked an access-gated page, so you are not asked for the code on
              every visit. Set only if you unlock one, and signed so it cannot be forged.
            </td>
            <td>Until the access grant behind it expires</td>
          </tr>
        </tbody>
      </table></TableScroll>

      <h2 id="optional">3. The one optional cookie: remembering this device</h2>
      {deviceTrustOn ? (
        <>
          <p>
            Signing in requires a code emailed to you. If you have accepted above <em>and</em> you
            tick <strong>remember this device</strong> at sign-in, we set{' '}
            <code>{TRUSTED_DEVICE_COOKIE}</code> so that this browser is not asked for a code again
            for <strong>{deviceDays} days</strong>. Both steps are required: accepting the category
            is not the same as asking for the cookie, so the box arrives unticked. Decline above and
            the box is not offered at all, so the cookie cannot be set by accident.
          </p>
          <p>How it is built, since it is the one cookie that trades convenience for security:</p>
          <ul>
            <li>
              Only a hash of the token is stored, so nobody reading our database can mint a working
              cookie.
            </li>
            <li>
              The token rotates every time it is used, so a cookie copied off your machine stops
              working the next time your real browser signs in.
            </li>
            <li>
              It satisfies the sign-in factor and <strong>nothing else</strong>. It never reopens a
              screen that a panic control or a safety lock closed &mdash; that always needs a fresh
              code, deliberately, so that leaving a screen costs you nothing on the browser you left
              it on.
            </li>
          </ul>
          <p>
            <strong>To undo it:</strong> clear cookies for this site in your browser, which forgets
            this device immediately; or{' '}
            <Link href="/forgot-password">reset your password</Link>, which revokes{' '}
            <em>every</em> remembered device on your account at once. That is the control to use on a
            device you no longer have.
          </p>
        </>
      ) : (
        <p>
          Device trust is currently switched off for this deployment, so{' '}
          <code>{TRUSTED_DEVICE_COOKIE}</code> is never set and a code is required on every sign-in.
          There is no optional cookie at all.
        </p>
      )}

      <h2 id="not-set">4. What we do not set</h2>
      <ul>
        <li>
          <strong>No analytics cookies.</strong> No Google Analytics, no product-analytics SDK, no
          session recording.
        </li>
        <li>
          <strong>No advertising or cross-site tracking cookies</strong>, and no pixels placed for a
          third party.
        </li>
        <li>
          <strong>No third-party captcha cookie.</strong> Our captcha is self-hosted and
          proof-of-work based: the challenge runs on our own infrastructure, so no outside company
          receives your browsing signals in order to tell humans from bots.
        </li>
        <li>
          <strong>No social media cookies.</strong> The social links in the footer are plain links.
          Nothing is embedded that could set a cookie before you click.
        </li>
      </ul>
      <p>
        Your conversations with ChatRestore, your journal and your case profile are never used to
        build an advertising profile. That is covered by the{' '}
        <Link href="/privacy">Privacy Policy</Link> and the{' '}
        <Link href="/responsible-ai">Responsible AI Policy</Link>, not by this page.
      </p>

      <h2 id="similar">5. Other storage in your browser</h2>
      <p>
        Cookies are not the only thing a site can keep on your device. For completeness: we may use
        your browser&apos;s own local storage for interface state &mdash; a panel you collapsed, a
        draft you have not sent, a preference about how something is displayed. It stays in your
        browser, it is not sent to us, and clearing site data removes it.
      </p>

      <h2 id="browser-controls">6. Controlling cookies in your browser</h2>
      <p>
        Every browser lets you see the cookies a site has set, delete them, and refuse them. In
        Chrome, Edge, Firefox and Safari, look for <em>cookies and site data</em> under privacy
        settings. Cookies set by {LEGAL.product} are prefixed{' '}
        <code>myvow_</code> or <code>next-auth</code>, so they are easy to pick out of a list.
      </p>
      <p>
        <strong>What refusing them costs you.</strong> Blocking the session and CSRF cookies makes
        sign-in impossible &mdash; not inconvenient, impossible &mdash; because they are how the
        site knows the next request is still you. Reading the public pages, this one included, needs
        no cookies at all.
      </p>
      <p>
        Browsers also send <em>Do Not Track</em> and <em>Global Privacy Control</em> signals. We do
        not need to act on them to honour their intent: there is no tracking or sale of personal
        information here to opt out of, as the <Link href="/privacy">Privacy Policy</Link> states
        for California residents.
      </p>

      <h2 id="real-choices">7. The other privacy choices you have</h2>
      <p>
        The control in section 1 is the only cookie decision there is. These are the rest of the
        privacy choices worth your time, and none of them is a cookie:
      </p>
      <ul>
        <li>
          <strong>Whether we may learn from your conversations.</strong> Off unless you opt in,
          anonymised first, and withdrawing it never affects your access. In your account settings.
          This is the consequential one, and it has nothing to do with cookies.
        </li>
        <li>
          <strong>Exporting everything we hold</strong> about you, as a download, from your account
          settings.
        </li>
        <li>
          <strong>Deleting your account</strong>, which removes your journal, conversations,
          community posts and case profile and anonymises what we must keep by law.
        </li>
      </ul>

      <h2 id="changes">8. Changes, and how to ask</h2>
      <p>
        If we ever introduce another cookie that is not strictly necessary, we will ask for your
        consent before setting it, and the control in section 1 will grow a switch for it. We will
        not quietly fold a new category into an answer you gave about this one: a fresh category
        means a fresh question.
      </p>
      <p>
        Questions about anything here, or a cookie in your browser you think we set and cannot
        explain: <strong>{COMPANY.privacyEmail}</strong>. We would genuinely like to know.
      </p>
    </LegalPage>
  )
}
