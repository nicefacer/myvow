import type { Metadata } from 'next'
import Link from 'next/link'
import ReactMarkdown from 'react-markdown'
import { LegalPage } from '@/components/legal/LegalPage'
import { activeDisclosureFor } from '@/lib/consent'
import { COMPANY } from '@/lib/company'
import { LEGAL } from '@/lib/legal'
import { SCOPE_COOKIES } from '@/lib/access-grants'
import { TRUSTED_DEVICE_COOKIE } from '@/lib/trusted-device'
import { companyUrl } from '@/lib/company'
import { TableScroll } from '@/components/ui/table-scroll'

/**
 * One privacy document, covering both the platform and the clinical lane.
 *
 * The Notice of Privacy Practices used to be its own page at /npp. Folding it
 * in was asked for, and it is NOT done by retyping the notice here. There is
 * exactly one notice: the sealed, clinical-only document in the disclosure
 * ledger, the same row /privacy-notice renders and binds an acknowledgement
 * to. Section 16 renders that row. A hand-written copy would be a second
 * notice -- which is the defect the old /npp page was rebuilt to remove, and a
 * posted notice that differs from the one members acknowledge is worse than
 * none.
 *
 * Three consequences follow, and all three are deliberate:
 *
 * - The page is `force-dynamic`. The ledger, not the build, decides which
 *   version is in force; a statically rendered page would keep posting v1
 *   after v2 was seeded.
 * - The sealed notice carries its OWN effective date and version, printed
 *   inside section 16 rather than in the page's date line. The page's date line
 *   still dates the hand-written sections. Two disagreeing dates in one header
 *   is exactly what LegalPage's `dateLine` prop exists to prevent.
 * - Section 16 states its scope -- the clinical-therapist lane only -- before
 *   the notice itself. The whole hazard of putting a HIPAA notice inside a
 *   general privacy policy is a reader concluding that HIPAA governs their
 *   journal and their ChatRestore conversations. It does not.
 *
 * 45 CFR 164.520(c)(3) requires the notice to be posted on the website. It
 * still is: here, linked from every footer, and /npp redirects to section 16
 * so the address that was published for it keeps working.
 */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/privacy') },
  title: 'Privacy Policy · MyVow',
  description:
    'How MyVow collects, uses, stores and protects your personal data — including the sensitive information you share with ChatRestore, and the HIPAA Notice of Privacy Practices for care with a licensed clinical therapist.',
}

/**
 * Formatted in UTC because effectiveFrom is stored as midnight UTC; a local
 * time zone west of Greenwich would print the day before the date the sealed
 * body itself states.
 */
function formatEffective(date: Date): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

/** The sealed clinical notice, or null when the ledger cannot be read. */
async function clinicalNotice() {
  try {
    return await activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')
  } catch (err) {
    // Nothing seeded, or the ledger could not be read. Saying so is the only
    // honest option: any text rendered from here instead would be a notice
    // nobody sealed.
    console.error('[privacy] clinical notice unavailable', err)
    return null
  }
}

export default async function PrivacyPolicyPage() {
  const notice = await clinicalNotice()
  return (
    <LegalPage
      selfHref="/privacy"
      title="Privacy Policy"
      subtitle="What we collect, why we collect it, who can see it, and the control you keep over it. Written plainly, because you are trusting us with the hardest parts of your life."
    >
      <h2 id="who-we-are">1. Who we are</h2>
      <p>
        {LEGAL.product} is operated by <strong>{LEGAL.legalName}</strong>
        {LEGAL.tradingName !== LEGAL.legalName ? <> (trading as {LEGAL.tradingName})</> : null},
        registered at {LEGAL.address}
        {LEGAL.registrationNumber ? <> under registration number {LEGAL.registrationNumber}</> : null}. We are the
        data controller for the personal data described in this policy.
      </p>
      <p>
        For any privacy question, or to exercise a right described in section 8, contact us at{' '}
        <strong>{LEGAL.privacyContact}</strong>. Our data protection contact is{' '}
        <strong>{LEGAL.dpoContact}</strong>.
      </p>
      <p>
        <strong>If you are here about clinical care</strong> &mdash; sessions with a licensed
        clinical therapist engaged through MyVow &mdash; the document you want is the{' '}
        <a href="#clinical-npp">Notice of Privacy Practices</a> in section 16. It is the sealed
        HIPAA notice, with its own effective date, and it governs that care. Sections 1 to 15 govern
        everything else, and HIPAA does not apply to them.
      </p>

      <h2 id="sensitive-data">2. A note on sensitive data</h2>
      <p>
        {LEGAL.product} exists to support people through marital crisis. That means the information
        you share with us is, by its nature, some of the most sensitive data a person has: the state
        of your marriage, your emotional wellbeing, your faith, and sometimes your safety.
      </p>
      <p>
        Under the GDPR and comparable laws, some of this qualifies as{' '}
        <strong>special category data</strong> — in particular information revealing religious
        belief and data concerning health. We process it only on the basis of your{' '}
        <strong>explicit consent</strong>, given when you create an account and choose to use
        ChatRestore, the journal, or the community. You can withdraw that consent at any time by
        deleting your account (section 8).
      </p>

      <h2 id="what-we-collect">3. What we collect</h2>

      <h3>3.1 Information you give us</h3>
      <ul>
        <li>
          <strong>Account details</strong> — first and last name, email address, and optionally a
          phone number, postal address and avatar.
        </li>
        <li>
          <strong>Authentication data</strong> — a hashed password (we never store the password
          itself) and the six-digit verification codes we email you at sign-in. Each code is stored
          only as a one-way hash, expires after five minutes, and can be used once. MyVow will never
          ask you for a code by email, phone, text or chat.
        </li>
        <li>
          <strong>Conversations with ChatRestore</strong> — the messages you send and the structured
          responses returned, including risk classifications and any escalation flags.
        </li>
        <li>
          <strong>Journal entries and mood logs</strong> — private by default and visible only to
          you.
        </li>
        <li>
          <strong>Community posts and comments</strong> — visible to other members of the room you
          post in, and to our moderators.
        </li>
        <li>
          <strong>Case and assessment information</strong> — the profile ChatRestore builds to
          personalise your restoration pathway.
        </li>
        <li>
          <strong>Payment information</strong> — handled by our payment processor. We store a
          transaction reference, amount, currency and status. We never see or store your full card
          number.
        </li>
      </ul>

      <h3>3.2 Information we collect automatically</h3>
      <ul>
        <li>IP address and approximate location derived from it, for security and rate limiting.</li>
        <li>Browser and device information, for compatibility and abuse prevention.</li>
        <li>Audit records of privileged actions taken on your account.</li>
        <li>
          Strictly necessary cookies for your session and for cross-site request forgery
          protection. Our captcha is self-hosted and proof-of-work based, so it sets no
          third-party cookie and reports nothing to an outside company. Every cookie we set is
          listed on the <Link href="/cookie-preferences">Cookie Preferences</Link> page.
        </li>
      </ul>

      <h3>3.3 What we do not collect</h3>
      <p>
        We do not buy personal data from brokers, we do not run advertising trackers on the
        MyVow app, and we do not build advertising profiles from your conversations.
      </p>

      <h3>3.4 Data we hold, at a glance</h3>
      <TableScroll label="Table"><table>
        <thead>
          <tr>
            <th>Category</th>
            <th>Examples</th>
            <th>Special category?</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Identity</td>
            <td>Name, email, phone, postal address, avatar</td>
            <td>No</td>
          </tr>
          <tr>
            <td>Authentication</td>
            <td>Password hash, verification-code hashes, trusted-device token hashes, session tokens, sign-in timestamps</td>
            <td>No</td>
          </tr>
          <tr>
            <td>Conversation</td>
            <td>Messages to ChatRestore, structured responses, risk classifications</td>
            <td>Yes — health and religious belief</td>
          </tr>
          <tr>
            <td>Reflective</td>
            <td>Journal entries, mood logs, marriage timeline events</td>
            <td>Yes — health</td>
          </tr>
          <tr>
            <td>Community</td>
            <td>Posts, comments, moderation status</td>
            <td>Possibly, depending on what you write</td>
          </tr>
          <tr>
            <td>Case management</td>
            <td>Case profile, assessment answers, restoration plan, escalation records</td>
            <td>Yes — health</td>
          </tr>
          <tr>
            <td>Commercial</td>
            <td>Subscription tier, payment references, orders, wallet ledger</td>
            <td>No</td>
          </tr>
          <tr>
            <td>Technical</td>
            <td>IP address, user agent, audit log entries, captcha challenge records</td>
            <td>No</td>
          </tr>
        </tbody>
      </table></TableScroll>

      <h3>3.5 Sub-processors</h3>
      <p>
        We rely on a small number of providers to run the service. Each is bound by a written data
        processing agreement, is permitted to process your data only on our instructions, and is
        reviewed before onboarding. The categories are:
      </p>
      <ul>
        <li><strong>Cloud hosting and database</strong> — runs the application and stores your data.</li>
        <li><strong>Email delivery</strong> — sends verification, reset and notification emails.</li>
        <li><strong>Payment processing</strong> — takes card payments and manages subscriptions. They receive your card details directly; we never see them.</li>
        <li><strong>AI model inference</strong> — generates ChatRestore responses from the message and context we send.</li>
      </ul>
      <p>
        Our CAPTCHA is <strong>self-hosted</strong>: the proof-of-work challenge that protects
        registration and login runs entirely on our own infrastructure, so no third party receives
        your browsing signals in order to tell humans from bots.
      </p>
      <p>
        A current, named list of sub-processors is available on request from{' '}
        <strong>{LEGAL.privacyContact}</strong>. We will give existing subscribers at least 30
        days&apos; notice before adding a new sub-processor that processes personal data, and you may
        object.
      </p>

      <h2 id="why-we-use-it">4. Why we use your data, and our legal basis</h2>
      <TableScroll label="Table"><table>
        <thead>
          <tr>
            <th>Purpose</th>
            <th>Legal basis</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Creating and running your account</td>
            <td>Performance of a contract</td>
          </tr>
          <tr>
            <td>Providing ChatRestore guidance, plans and journalling</td>
            <td>Performance of a contract; explicit consent for special category data</td>
          </tr>
          <tr>
            <td>Detecting crisis and routing to a human counsellor</td>
            <td>Explicit consent; vital interests where there is a risk to life</td>
          </tr>
          <tr>
            <td>Moderating community content</td>
            <td>Legitimate interests in keeping the community safe</td>
          </tr>
          <tr>
            <td>Taking payment and issuing receipts</td>
            <td>Performance of a contract; legal obligation for tax records</td>
          </tr>
          <tr>
            <td>Security, fraud prevention and rate limiting</td>
            <td>Legitimate interests in protecting the service</td>
          </tr>
          <tr>
            <td>Improving the quality and safety of the model</td>
            <td>Consent (see section 5)</td>
          </tr>
        </tbody>
      </table></TableScroll>

      <h2 id="ai-and-training">5. ChatRestore, and how your conversations are used</h2>
      <p>
        Your conversations are processed to generate a response for you. They are also visible to
        our safety and moderation team where a message triggers a crisis classification or an
        escalation to a human counsellor — that review is the point of the safety layer, and it is
        not optional while you use the service.
      </p>
      <p>
        Where ChatRestore relies on a third-party model provider, your message content is transmitted
        to that provider to produce a response, under contractual terms that prohibit them from
        using it to train their own general-purpose models.
      </p>
      <p>
        <strong>Improving our own model.</strong> We would like to learn from anonymised
        conversation patterns and from the thumbs-up/thumbs-down feedback you give. We only do this
        where you have consented, and the data is stripped of identifying details first. Withdrawing
        this consent does not affect your access to the service.
      </p>
      <p>
        <strong>ChatRestore is not a therapist, doctor, or lawyer.</strong> It does not diagnose,
        prescribe, or provide legal advice, and it is not a substitute for emergency services. If
        you are in immediate danger, contact your local emergency number.
      </p>
      <p>
        How the model is built, what its safety layer does, what it is never allowed to decide, and
        how to report a harmful response are set out in our{' '}
        <Link href="/responsible-ai">Responsible AI Policy</Link>.
      </p>

      <h2 id="sharing">6. Who we share data with</h2>
      <p>We share personal data only with:</p>
      <ul>
        <li>
          <strong>Service providers</strong> acting on our instructions — hosting, database,
          email delivery, payment processing, AI model inference and captcha services. Each is bound
          by a written data processing agreement. When ChatRestore searches the web it uses a search
          service we run ourselves, which passes public search engines only a short generic query
          written for the purpose — never your message, your name or the details of your situation.
        </li>
        <li>
          <strong>Coaches and counsellors</strong> you are matched with, and only the information
          needed for them to support you.
        </li>
        <li>
          <strong>Our moderation and safety team</strong>, for community content and escalated
          cases.
        </li>
        <li>
          <strong>Authorities</strong>, where we are legally required to disclose, or where
          disclosure is necessary to prevent serious harm to you or another person.
        </li>
      </ul>
      <p>
        We do not sell your personal data, and we do not share it for cross-context behavioural
        advertising.
      </p>

      <h2 id="transfers">7. International transfers</h2>
      <p>
        Some of our providers operate outside your country. Where data leaves the{' '}
        {LEGAL.jurisdiction} or the European Economic Area, we rely on an adequacy decision where
        one exists, and otherwise on Standard Contractual Clauses together with additional technical
        measures such as encryption in transit and at rest.
      </p>

      <h2 id="your-rights">8. Your rights</h2>
      <p>Depending on where you live, you have the right to:</p>
      <ul>
        <li>
          <strong>Access</strong> the personal data we hold about you — available immediately as a
          JSON download from your settings page.
        </li>
        <li>
          <strong>Rectify</strong> inaccurate data.
        </li>
        <li>
          <strong>Erase</strong> your data. The <em>Delete account</em> control in your settings
          removes your journal, conversations, community posts, case profile, subscription records
          and sign-in verification records, and anonymises your remaining account record.
        </li>
        <li>
          <strong>Restrict</strong> or <strong>object to</strong> processing based on legitimate
          interests.
        </li>
        <li>
          <strong>Port</strong> your data to another service, using the same export.
        </li>
        <li>
          <strong>Withdraw consent</strong> at any time, without affecting processing already
          carried out.
        </li>
        <li>
          <strong>Complain</strong> to your data protection supervisory authority.
        </li>
      </ul>
      <h3>8.1 How quickly we answer</h3>
      <p>
        The deadline depends on the law you are relying on, so both are stated rather than averaged
        into one promise:
      </p>
      <TableScroll label="Table"><table>
        <thead>
          <tr>
            <th>If you are relying on</th>
            <th>We acknowledge</th>
            <th>We answer substantively</th>
            <th>Extension</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>GDPR / UK GDPR</td>
            <td>Promptly</td>
            <td>Within one month</td>
            <td>Up to two further months where the request is complex, with reasons</td>
          </tr>
          <tr>
            <td>CCPA / CPRA (California)</td>
            <td>Within 10 business days</td>
            <td>Within 45 calendar days</td>
            <td>A further 45 days where necessary, with notice</td>
          </tr>
        </tbody>
      </table></TableScroll>
      <p>
        We verify who you are before acting on a request, proportionately to what is being asked
        for — a deletion needs more confidence than a question. We will not demand documents we do
        not need, and we do not charge for a request or make you create an account to send one.
      </p>
      <p>
        <strong>A limit worth stating plainly.</strong> Some records — completed orders, payment
        records, and audit logs — are retained after deletion because we are legally required to
        keep them. Your personal details are stripped from them.
      </p>

      <h2 id="retention">9. How long we keep data</h2>
      <ul>
        <li>
          <strong>Account and profile data</strong> — while your account is active, then anonymised
          on deletion.
        </li>
        <li>
          <strong>Conversations, journal entries and case profiles</strong> — while your account is
          active; deleted when you delete your account.
        </li>
        <li>
          <strong>Escalated case records</strong> — retained for as long as necessary for the
          safeguarding purpose, and then deleted.
        </li>
        <li>
          <strong>Payment and tax records</strong> — for the period required by law in{' '}
          {LEGAL.jurisdiction}, typically six to seven years.
        </li>
        <li>
          <strong>Security and audit logs</strong> — up to 24 months.
        </li>
      </ul>

      <h2 id="security">10. How we protect your data</h2>
      <ul>
        <li>Passwords are hashed with bcrypt; we never store them in a readable form.</li>
        <li>
          A six-digit code, emailed to you, is required as a second factor before any dashboard can be
          reached. It expires after five minutes and works once, and MyVow will never ask you for it.
        </li>
        <li>Sensitive fields are encrypted at rest, and all traffic is encrypted in transit.</li>
        <li>Access to production data is limited to staff who need it, and is audit-logged.</li>
        <li>Rate limiting and captcha protect the authentication endpoints from automated abuse.</li>
      </ul>
      <p>
        No system is perfectly secure. If a breach affects your rights and freedoms, we will notify
        you and the relevant supervisory authority without undue delay, and within 72 hours where
        required.
      </p>

      <h2 id="automated-decisions">10a. Automated decision-making</h2>
      <p>
        ChatRestore classifies the risk level of your messages and can flag a conversation for human
        review. This is automated processing, and it matters, so we want to be explicit about it:
      </p>
      <ul>
        <li>
          <strong>What is automated.</strong> Risk classification, pathway recommendation, and the
          decision to escalate a case to a person.
        </li>
        <li>
          <strong>What it does not do.</strong> It does not deny you access to the service, set your
          price, or make any decision producing a legal effect on you.
        </li>
        <li>
          <strong>Human involvement.</strong> Every escalation is reviewed by a person before any
          action is taken toward you.
        </li>
        <li>
          <strong>Your rights.</strong> You can ask for human review of any automated
          classification, express your point of view, and contest the outcome. Write to{' '}
          <strong>{LEGAL.privacyContact}</strong>.
        </li>
      </ul>
      <p>
        Because the model can be wrong, a classification is a prompt for care, never a diagnosis.
      </p>

      <h2 id="children">11. Children</h2>
      <p>
        {LEGAL.product} is intended for adults aged 18 and over. We do not knowingly collect data
        from children. If you believe a child has created an account, contact{' '}
        <strong>{LEGAL.privacyContact}</strong> and we will delete it.
      </p>

      <h2 id="cookies">12. Cookies</h2>
      <p>
        We use only cookies that are strictly necessary to run the service, plus one you choose
        yourself at sign-in. Because we set no analytics, advertising or cross-site tracking
        cookies, no consent banner is required — there is nothing optional to consent to. The full
        inventory, with the controls you have over each one, is on the{' '}
        <Link href="/cookie-preferences">Cookie Preferences</Link> page; the table below is the
        summary.
      </p>
      <TableScroll label="Table"><table>
        <thead>
          <tr>
            <th>Cookie</th>
            <th>Purpose</th>
            <th>Lifetime</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Session token</td>
            <td>Keeps you signed in and carries your verification state</td>
            <td>Session, or 30 days with &ldquo;remember me&rdquo;</td>
          </tr>
          <tr>
            <td>CSRF token</td>
            <td>Protects sign-in and form submissions against cross-site request forgery</td>
            <td>Session</td>
          </tr>
          <tr>
            <td>Callback URL</td>
            <td>Returns you to the page you were heading for after sign-in</td>
            <td>Session</td>
          </tr>
          <tr>
            <td>
              Trusted device (<code>{TRUSTED_DEVICE_COOKIE}</code>)
            </td>
            <td>
              Set <strong>only if you tick &ldquo;remember this device&rdquo;</strong> when you enter
              a sign-in code, so that this browser is not asked for a code again. Stored as a hash,
              rotated on every use, and it satisfies the sign-in factor and nothing else — it never
              reopens a screen a panic control or safety lock closed. Resetting your password
              revokes it on every device.
            </td>
            <td>30 days by default; never set if you leave the box unticked</td>
          </tr>
          <tr>
            <td>
              Access grant (<code>{SCOPE_COOKIES.ROADMAP.name}</code>,{' '}
              <code>{SCOPE_COOKIES.MILESTONES.name}</code>)
            </td>
            <td>
              Remembers that you unlocked an access-gated page, so the code is not asked for on
              every visit. Set only if you unlock one, and signed so it cannot be forged.
            </td>
            <td>Until the grant behind it expires</td>
          </tr>
        </tbody>
      </table></TableScroll>
      <p>
        Our CAPTCHA is self-hosted and proof-of-work based. It sets no tracking cookie and reports
        nothing to a third party.
      </p>
      <p>
        You can block or delete cookies in your browser, but sign-in will not work without the
        session and CSRF cookies.
      </p>

      <h2 id="regional">13. Regional rights</h2>
      <h3>13.1 California residents</h3>
      <p>
        Under the CCPA and CPRA you have the right to know what we collect and why, to a copy of
        it, to correct it, to delete it, to opt out of the sale or sharing of personal information,
        and to limit our use of sensitive personal information.
      </p>
      <ul>
        <li>
          <strong>We do not sell or share personal information</strong> as those terms are defined,
          and we have not in the preceding twelve months. There is accordingly no opt-out link to
          give you, and <em>Global Privacy Control</em> and <em>Do Not Track</em> signals have
          nothing here to act on.
        </li>
        <li>
          <strong>Sensitive personal information.</strong> By its nature this service collects
          information revealing religious belief and information concerning health, which the CPRA
          treats as sensitive. We use it only to deliver the service you asked for and to meet our
          safety obligations — never to infer characteristics about you, and never for advertising.
          Those are the purposes the CPRA permits without a limitation right attaching, which is
          why there is no toggle: the use is already limited to them.
        </li>
        <li>
          <strong>No discrimination.</strong> Exercising a right does not change your price, your
          plan or the service you receive.
        </li>
        <li>
          <strong>An authorised agent</strong> may make a request on your behalf, with proof that
          you authorised them.
        </li>
        <li>
          <strong>No financial incentive.</strong> We offer no reward, discount or loyalty benefit
          in exchange for personal information.
        </li>
      </ul>
      <p>
        The categories we collect, the purposes, and who we disclose them to are in sections 3, 4
        and 6 above; that is the notice at collection required of us, and the timescales in section
        8.1 are the ones we answer a California request in.
      </p>
      <h3>13.2 UK and EEA residents</h3>
      <p>
        The rights in section 8 are your GDPR/UK GDPR rights. You may complain to your national
        supervisory authority — in the UK, the Information Commissioner&apos;s Office.
      </p>

      <h2 id="changes">14. Changes to this policy</h2>
      <p>
        We will post any change here and update the date at the top. Where a change materially
        affects how we use your data, we will notify you by email before it takes effect.
      </p>

      <h2 id="contact">15. Contact</h2>
      <p>
        Privacy questions: <strong>{LEGAL.privacyContact}</strong>
        <br />
        Data protection contact: <strong>{LEGAL.dpoContact}</strong>
        <br />
        Post: {LEGAL.legalName}, {LEGAL.address}
      </p>
      <p>
        See also our <Link href="/terms">Terms &amp; Conditions</Link>, the{' '}
        <Link href="/license">License</Link> covering what you may do with what we sell, the{' '}
        <Link href="/responsible-ai">Responsible AI Policy</Link> covering how ChatRestore is built
        and governed, the <Link href="/cookie-preferences">Cookie Preferences</Link> inventory, and
        our <Link href="/refund">Refund Policy</Link>. The Terms &amp; Conditions close with an
        index of everything we publish and the mailbox for each kind of request.
      </p>

      <h2 id="clinical-npp">16. Annexe: Notice of Privacy Practices (clinical care only)</h2>
      <p>
        <strong>What this annexe covers, and what it does not.</strong> MyVow has one lane in which
        it handles protected health information as a HIPAA covered entity: care you receive from a{' '}
        <strong>licensed clinical therapist</strong> engaged through MyVow. The notice below governs
        that care and nothing else.
      </p>
      <p>
        It does <strong>not</strong> govern your ChatRestore conversations, your journal, the
        community, coaching with a non-clinical practitioner, or anything else described in sections
        1 to 15 above. Those are not clinical care, HIPAA does not apply to them, and this annexe
        does not extend it to them. Sections 1 to 15 are what govern them.
      </p>
      <p>
        It is printed here as an annexe rather than as a clause because it is a separate legal
        instrument: a sealed, versioned document with its own effective date, rendered from the
        record a member acknowledges. Nothing in sections 1 to 15 amends it, and it does not amend
        them.
      </p>
      <p>
        Two things above therefore do not apply to this annexe. The{' '}
        <strong>&ldquo;Last updated&rdquo;</strong> date at the top of this page dates the
        hand-written sections; the notice carries its own effective date, printed below. And where
        this page warns that operating-entity details are still unset, that warning is about those
        same hand-written sections &mdash; the notice below is sealed, and its text is whatever the
        disclosure record holds, placeholders or none.
      </p>
      {notice ? (
        <>
          <p>
            <strong>
              Effective {formatEffective(notice.effectiveFrom)} &middot; Version {notice.version}
            </strong>
            <br />
            <span className="text-sm">
              This is the notice in force. It is read from the disclosure record, which is the same
              text a member acknowledges &mdash; not a copy of it.
            </span>
          </p>
          <div data-testid="npp-body">
            {/*
              The sealed body opens with its own level-one heading. This page's
              h1 is the policy title and sections are h2, so the notice's
              headings step down to h3 and below -- otherwise the annexe would
              outrank the section that introduces it.
            */}
            <ReactMarkdown
              components={{
                h1: 'h3',
                h2: 'h4',
                h3: 'h5',
              }}
            >
              {notice.bodyMarkdown}
            </ReactMarkdown>
          </div>
          <p>
            Seeing a licensed therapist through MyVow? You can record that you have received this
            notice on the <Link href="/privacy-notice">acknowledgement page</Link>.
          </p>
        </>
      ) : (
        <p role="alert" data-testid="npp-unavailable">
          This notice is temporarily unavailable. To get a copy, please write to{' '}
          <a href={`mailto:${COMPANY.privacyEmail}`}>{COMPANY.privacyEmail}</a>. If you are about to
          start a session with a licensed therapist, please do not begin until you have read it.
        </p>
      )}
    </LegalPage>
  )
}
