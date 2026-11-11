import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'

/**
 * How to tell us about a security hole, and what we promise in return.
 *
 * Why this is published rather than left to a mailbox: the /legal hub already
 * routes "a security vulnerability, before you disclose it anywhere else" to
 * the support address, and that line asks a researcher to trust us without
 * telling them anything about what happens next. A disclosure policy is the
 * part a researcher reads before deciding whether reporting is safe for them,
 * and the absence of one is itself a reason to publish somewhere else first.
 *
 * Two things this page deliberately does not do. It does not invent a bug
 * bounty: there is no budget for one, and a policy that implies payment and
 * then does not pay is worse than one that says so. And it does not promise a
 * staffed response window -- MyVow is a small pre-launch team with no front
 * desk, so the acknowledgement line is written as a target we can meet rather
 * than an SLA we cannot.
 *
 * The data this product holds -- marriage case files, crisis conversations,
 * journal entries -- is why the rules for researchers are stricter here than
 * the usual template: section 5 asks testers to stop at the first sight of
 * another person's data rather than prove impact with it.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/responsible-disclosure') },
  title: 'Responsible Disclosure Policy · MyVow',
  description:
    'How to report a security vulnerability in MyVow: what is in scope, what is not, the rules that keep a researcher inside our safe harbour, and what we commit to in return.',
}

export default function ResponsibleDisclosurePage() {
  return (
    <LegalPage
      selfHref="/responsible-disclosure"
      usesEntityDetails={false}
      title="Responsible Disclosure Policy"
      subtitle="If you have found a security vulnerability in MyVow, this page tells you where to send it, what we will do with it, and the conditions under which we will not come after you for finding it."
    >
      <h2 id="purpose">1. Purpose</h2>
      <p>
        We would rather hear about a vulnerability from you than from the people it was used
        against. This policy sets out how to report one to {COMPANY.legalName}, what we consider in
        scope, and the commitments we make to a researcher who reports in good faith.
      </p>
      <p>
        It matters more here than on an average web product. MyVow holds marriage case files, crisis
        conversations, journal entries and clinical records. A flaw that exposes one account does
        not expose a shopping history; it exposes the worst month of someone&apos;s life to a person
        they may be hiding from. Please treat anything you find with that in mind.
      </p>
      <p>
        If the same flaw affects several providers — a shared dependency, a platform
        misconfiguration, a pattern in a framework — please report it to each of them separately.
        We will not do that on your behalf.
      </p>

      <h2 id="scope-systems">2. Systems in scope</h2>
      <p>
        Internet-facing systems operated by us: <strong>{COMPANY.siteHostname}</strong> and its
        subdomains, including the Matrimony+ coach site and the ChatRestore product site, and the
        APIs beneath them.
      </p>
      <p>
        <strong>Out of scope:</strong> systems run by third parties, even where they sit behind our
        domain or we link to them. Our hosting provider, database provider, object storage, email
        delivery, payment processor, captcha provider and model inference providers each run their
        own disclosure programme, and a report about their infrastructure should go to them. If you
        are unsure which side of the line something falls on, send it to us and say so.
      </p>

      <h2 id="scope-vulns">3. Vulnerabilities in scope</h2>
      <p>Technical flaws in systems we operate. Among others:</p>
      <ul>
        <li>Authentication and session flaws, including bypass of the emailed second-factor code</li>
        <li>
          Authorisation flaws: reading or writing another account&apos;s data, crossing a portal
          boundary, reaching an administrative page or API without the grant it requires, or
          defeating row-level isolation
        </li>
        <li>Injection of any kind, including SQL injection and cross-site scripting</li>
        <li>Cross-site request forgery with a demonstrated effect</li>
        <li>Server-side request forgery, directory traversal, and insecure direct object references</li>
        <li>Exposure of secrets, keys or personal data through a misconfiguration</li>
        <li>Flaws in the encryption, key handling or audit logging of sensitive records</li>
      </ul>

      <h3>3.1 Out of scope</h3>
      <p>At our discretion, the following are normally not treated as reportable vulnerabilities:</p>
      <ul>
        <li>Findings from an automated scanner with no working proof of concept</li>
        <li>
          Missing hardening headers, cookie flags, or email configuration best practice, with no
          demonstrated impact
        </li>
        <li>Denial of service, volumetric testing, and brute force against unauthenticated endpoints</li>
        <li>Rate-limit findings without a demonstrated bypass of a control that matters</li>
        <li>Social engineering of our staff, members, coaches or counsellors, and physical intrusion</li>
        <li>Clickjacking on pages with no sensitive action, and self-XSS</li>
        <li>Vulnerabilities in a third-party dependency with a patch released fewer than 30 days ago</li>
        <li>Theoretical issues that require an already-compromised device or an insider</li>
      </ul>

      <h3>3.2 Model behaviour is not a vulnerability report</h3>
      <p>
        Jailbreaks, prompt injection against ChatRestore, unsafe or harmful model output, and
        failures of the safety layer are handled under the{' '}
        <Link href="/responsible-ai">Responsible AI Policy</Link>, which has its own reporting route
        and its own commitments. Send those there rather than here, and they will be looked at by
        the people who can act on them.
      </p>
      <p>
        One exception: if a prompt-injection chain lets you read or change another person&apos;s
        data, or reach a system you should not reach, that is a security vulnerability and belongs
        on this page.
      </p>

      <h2 id="how-to-report">4. How to report</h2>
      <p>
        Email <strong>{COMPANY.supportEmail}</strong> with &ldquo;Security&rdquo; in the subject
        line. We do not run a third-party bug bounty platform, and we do not operate a paid bounty —
        see section 7. If you would prefer to send the report encrypted, say so in a first email
        and we will arrange a key with you.
      </p>
      <p>Please include:</p>
      <ul>
        <li>One vulnerability per report</li>
        <li>Where it is: the exact URL, endpoint or parameter</li>
        <li>Reproduction steps precise enough for us to follow without guessing</li>
        <li>A proof of concept, using your own test account only</li>
        <li>What an attacker could do with it, and your view of the severity</li>
        <li>Any remediation advice you want to offer, which is welcome and never required</li>
        <li>Whether you intend to publish, and when</li>
      </ul>

      <h2 id="rules">5. Rules for researchers</h2>
      <p>
        Meet these conditions and we will treat your research as good faith, which is what the safe
        harbour in section 8 turns on.
      </p>
      <ul>
        <li>
          <strong>Test only against your own accounts.</strong> Register a test account; do not use
          an account belonging to anyone else, and do not attempt to access a real member&apos;s
          conversations, journal, case profile or clinical records.
        </li>
        <li>
          <strong>Stop at the first sight of someone else&apos;s data.</strong> If a flaw exposes
          another person&apos;s information, you have proved the vulnerability. Do not enumerate, do
          not pivot, and do not collect more to strengthen the report. Tell us what you saw in
          general terms, and we will reproduce it ourselves.
        </li>
        <li>
          <strong>Do not retain, copy or share what you find.</strong> Delete any personal data you
          came across as soon as the report is filed, and tell us you have done so.
        </li>
        <li>
          <strong>Do not disrupt the service.</strong> No denial of service, no load testing, no
          mass automated scanning, no spamming of our email or notification pipelines. People are
          using this product in a bad week; an outage you cause is a person who could not reach it.
        </li>
        <li>
          <strong>Exploit no further than needed</strong> to demonstrate the issue, and never to
          establish persistence or to alter or destroy data.
        </li>
        <li>
          <strong>No social engineering</strong> of staff, coaches, counsellors or members, and no
          physical testing of any premises.
        </li>
        <li>
          <strong>Keep it confidential until we say otherwise</strong> — see section 6 for the
          timeline we work to. Do not publish, and do not demand payment in exchange for withholding
          publication. A report conditioned on a payment is not a disclosure and is handled as an
          extortion attempt.
        </li>
        <li>
          <strong>Comply with the law</strong> where you are and where we are, including sanctions
          and export controls.
        </li>
      </ul>

      <h2 id="what-we-do">6. What we commit to in return</h2>
      <ul>
        <li>
          <strong>Acknowledgement within five business days.</strong> That is a target we can meet,
          not a staffed service desk: MyVow is a small pre-launch team. If you have not heard from
          us in that window, send a follow-up rather than assuming the report was ignored.
        </li>
        <li>
          <strong>An assessment, and a straight answer.</strong> We will tell you whether we have
          reproduced it, whether we consider it in scope, and what we intend to do.
        </li>
        <li>
          <strong>Updates while it is open</strong>, and a note when it is fixed.
        </li>
        <li>
          <strong>We will not pass your identity on</strong> to anyone outside the company unless
          the law requires it or you ask us to.
        </li>
        <li>
          <strong>Credit, if you want it.</strong> Tell us how you would like to be named, or tell
          us you would rather not be.
        </li>
        <li>
          <strong>No legal action</strong> for research conducted under this policy. See section 8.
        </li>
      </ul>
      <p>
        Where a vulnerability has led to a personal data breach, our notification duties to affected
        people and to regulators are set out in the{' '}
        <Link href="/privacy">Privacy Policy</Link> and run independently of this policy.
      </p>

      <h2 id="no-bounty">7. We do not pay a bounty</h2>
      <p>
        There is no monetary reward programme. We are saying so plainly rather than leaving it
        unsaid: if payment is the reason you would file, this is not the programme for you, and we
        would rather you knew that before spending your time. Credit, a direct line to the people
        who fix it, and a straight answer are what we have to offer.
      </p>

      <h2 id="safe-harbour">8. Safe harbour</h2>
      <p>
        If you make a good-faith effort to follow this policy, we will not bring or support legal
        action against you for your research, and we will not report you to law enforcement for it.
        If a third party brings an action against you for work that was within this policy, tell us
        and we will make clear that it was authorised.
      </p>
      <p>
        This protection covers what this policy permits and nothing beyond it. It does not apply to
        accessing another person&apos;s data beyond the first proof, to retaining or publishing what
        you found, to disrupting the service, or to any demand for payment. It cannot waive the
        rights of third parties, and it does not override a law that applies to you where you live.
      </p>

      <h2 id="changes">9. Changes</h2>
      <p>
        We may update this policy. A vulnerability you disclosed before a change is governed by the
        version in effect on the day you disclosed it.
      </p>

      <h2 id="contact">10. Contact</h2>
      <p>
        Security reports: <strong>{COMPANY.supportEmail}</strong>, with
        &ldquo;Security&rdquo; in the subject line.
        <br />
        Harmful or unsafe model behaviour:{' '}
        <Link href="/responsible-ai">Responsible AI Policy</Link>.
        <br />
        Privacy questions and data breach concerns: <strong>{COMPANY.privacyEmail}</strong>.
        <br />
        Anything else: <Link href="/contact">the contact form</Link>.
      </p>
      <p>
        {COMPANY.legalName}
        <br />
        {COMPANY.address.line1}, {COMPANY.address.line2}
        <br />
        {COMPANY.address.city}, {COMPANY.address.region} {COMPANY.address.postalCode},{' '}
        {COMPANY.address.country}
      </p>
    </LegalPage>
  )
}
