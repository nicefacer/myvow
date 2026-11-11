import type { Metadata } from 'next'
import Link from 'next/link'
import { chatrestoreSiteHref } from '@/lib/site-urls'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY } from '@/lib/company'
import { LEGAL } from '@/lib/legal'
import { COMPANY, companyUrl } from '@/lib/company'

/**
 * One terms document: the account agreement, the website terms, and the index
 * of everything else we publish.
 *
 * It was three pages for a day -- /terms, /site-terms and a /legal hub -- and
 * consolidating them was asked for. Both of the others are folded in whole:
 * the website terms as section 18, the directory and the mailbox table as
 * sections 19 and 20. Their old addresses redirect here.
 *
 * Sections 1 to 17 are UNCHANGED, including the lettered ones (5a, 8.3a, 16a,
 * 16b, 16c). That is the point of appending rather than reorganising: this
 * repository cites terms sections by number from the Refund Policy, the
 * License, the Responsible AI Policy and the Privacy Policy, the lettering
 * itself is the trace of earlier amendments, and a section number is the kind
 * of thing that gets quoted in an email or a dispute. Renumbering would have
 * silently repointed every one of those citations.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/terms') },
  title: 'Terms & Conditions · MyVow',
  description:
    'The agreement between you and MyVow: what the service is, what it is not, what you may do with it, how subscriptions work, the terms for using this website, and where to write about each kind of request.',
}

/**
 * The contents list. Long documents need one, and this one is now long enough
 * that a reader looking for the crisis section or the billing section should
 * not have to scroll for it. Each entry matches an `id` on the heading below.
 */
const CONTENTS: { href: string; label: string }[] = [
  { href: '#agreement', label: '1. This agreement' },
  { href: '#eligibility', label: '2. Eligibility' },
  { href: '#accounts', label: '3. Your account' },
  { href: '#not-professional-advice', label: '4. What ChatRestore is, and is not' },
  { href: '#acceptable-use', label: '5. Acceptable use' },
  { href: '#conduct', label: '5a. How you treat other people' },
  { href: '#your-content', label: '6. Your content' },
  { href: '#our-content', label: '7. Our content' },
  { href: '#subscriptions', label: '8. Subscriptions and payment' },
  { href: '#coaches', label: '9. Coaches and third-party practitioners' },
  { href: '#availability', label: '10. Availability' },
  { href: '#warranties', label: '11. Disclaimer of warranties' },
  { href: '#liability', label: '12. Limitation of liability' },
  { href: '#indemnity', label: '13. Indemnity' },
  { href: '#termination', label: '14. Suspension and termination' },
  { href: '#changes', label: '15. Changes to these Terms' },
  { href: '#law', label: '16. Governing law and disputes' },
  { href: '#general', label: '17. General' },
  { href: '#website', label: '18. Using this website' },
  { href: '#directory', label: '19. The other policies' },
  { href: '#mailboxes', label: '20. Which mailbox to write to' },
  { href: '#contact', label: '21. Contact' },
]

export default function TermsPage() {
  return (
    <LegalPage
      selfHref="/terms"
      dateLine="Last updated: 6 November 2026 (section 4a added)"
      title="Terms & Conditions"
      subtitle="The agreement between you and MyVow, the terms for using this website, and where to write about each kind of request. Please read section 4 carefully — it explains what ChatRestore is not, and when you must seek help elsewhere."
    >
      <nav aria-label="Contents" className="not-prose mb-12 rounded-2xl border border-mv-plum/15 bg-white/60 p-5 sm:p-6">
        <p className="mb-3 text-sm font-semibold text-mv-plum">Contents</p>
        <ul className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
          {CONTENTS.map((item) => (
            <li key={item.href}>
              <a
                href={item.href}
                className="text-sm text-mv-ink/70 underline decoration-mv-plum/25 hover:text-mv-plum"
              >
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <h2 id="agreement">1. This agreement</h2>
      <p>
        These Terms form a binding agreement between you and <strong>{LEGAL.legalName}</strong>
        {LEGAL.tradingName !== LEGAL.legalName ? <> (trading as {LEGAL.tradingName})</> : null} (&ldquo;we&rdquo;,
        &ldquo;us&rdquo;), covering your use of the {LEGAL.product} website, applications and
        services (the &ldquo;Service&rdquo;).
      </p>
      <p>
        By creating an account or using the Service you accept these Terms. If you do not accept
        them, do not use the Service.
      </p>
      <p>
        <strong>If you have no account</strong>, most of what follows does not apply to you: you
        have agreed to no subscription and opened no account. What governs your reading of this
        website is <a href="#website">section 18</a>, and it applies whether or not you ever sign
        up. Section 19 indexes our other policies, and section 20 says where to write about each
        kind of request.
      </p>

      <h2 id="eligibility">2. Eligibility</h2>
      <p>
        You must be at least 18 years old and legally capable of entering a contract. By using the
        Service you confirm that you are, and that any information you give us is accurate.
      </p>

      <h2 id="accounts">3. Your account</h2>
      <ul>
        <li>You must verify your email address before your account becomes fully active.</li>
        <li>
          You must enter a <strong>verification code</strong> that we email to you. It is required as a
          second factor when you sign in, expires after five minutes, and MyVow will never ask you for
          it. Keep access to your email account secure.
        </li>
        <li>
          You are responsible for activity under your account. Tell us at{' '}
          <strong>{LEGAL.supportContact}</strong> immediately if you suspect unauthorised access.
        </li>
        <li>One person, one account. Do not share credentials or let anyone else use your account.</li>
      </ul>

      <h2 id="not-professional-advice">4. What ChatRestore is — and what it is not</h2>
      <p>
        <strong>
          ChatRestore is a scripture-anchored support tool. It is not a licensed therapist,
          psychologist, physician, lawyer, or emergency service.
        </strong>
      </p>
      <ul>
        <li>It does not diagnose or treat any medical or psychological condition.</li>
        <li>It does not provide legal advice about divorce, custody, or any other matter.</li>
        <li>It cannot dispatch emergency assistance.</li>
        <li>
          Its guidance is generated by a model. It can be wrong. Use your judgement, and consult a
          qualified professional for decisions that matter.
        </li>
      </ul>
      <p>
        <strong>
          If you are in immediate danger, or you are considering harming yourself or someone else,
          stop and contact your local emergency number or a crisis line now.
        </strong>{' '}
        The Service is not monitored in real time and must never be relied on as a route to
        emergency help.
      </p>
      <p>
        Where our safety layer detects risk, we may share the relevant conversation with our safety
        team or route it to a counsellor. You consent to this as a condition of using the Service.
      </p>

      <h3>4.1 Crisis and safeguarding</h3>
      <p>
        By using the Service you acknowledge and accept the following, which are conditions of
        access rather than options:
      </p>
      <ul>
        <li>
          Messages are automatically screened for indicators of danger, self-harm, or harm to
          others.
        </li>
        <li>
          Where risk is detected, the Service will interrupt normal responses and present crisis
          guidance instead.
        </li>
        <li>
          Relevant conversation content may be disclosed to our safety team, to a counsellor, or —
          where there is a credible and imminent risk to life — to emergency or safeguarding
          authorities.
        </li>
        <li>
          We may suspend an account where continued use appears to place you or another person at
          risk.
        </li>
      </ul>
      <p>
        Nothing in this section creates a duty of care to monitor your messages in real time, and
        you must not rely on the Service to summon help.
      </p>

      <h3>4.2 Accuracy and reliance</h3>
      <p>
        ChatRestore produces text by prediction. It can state something confidently and be wrong, omit
        something important, or misread your situation. You are responsible for the decisions you
        make. Before acting on anything consequential — legal steps, medical care, financial
        commitments, decisions about children — seek advice from a qualified professional.
      </p>

      <h3>4.3 Not a confidential or privileged relationship</h3>
      <p>
        Using the Service does not create a therapist-client, doctor-patient, attorney-client, or
        clergy-penitent relationship, and communications through it are not privileged. Where you
        engage an independent coach through the Service, any professional duty they owe you arises
        from your relationship with them, not with us.
      </p>

      <h2 id="ai-makes-mistakes">4a. AI makes mistakes</h2>
      <p>
        ChatRestore, and every other AI feature in our products, is an artificial intelligence. AI
        makes mistakes. Every ChatRestore conversation ends with a short reminder of this, and by
        using ChatRestore or any other {COMPANY.legalName} product you agree that you have read and
        accepted it.
      </p>
      <p>
        <strong>
          AI makes mistakes, which means MyVow is not liable for any mistake the AI may make in the
          course of your using ChatRestore or any of our products. You hold harmless{' '}
          {COMPANY.legalName}, a {COMPANY.entityType}, of any liability whatsoever, in all intents
          and purposes, arising from those mistakes.
        </strong>
      </p>
      <p>
        This section works alongside sections 4.2, 11 and 12. As section 11 says, nothing in these
        Terms excludes liability that cannot lawfully be excluded, and your statutory rights as a
        consumer are unaffected.
      </p>

      <h2 id="acceptable-use">5. Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Use the Service for anything unlawful, or to harass, threaten or abuse anyone.</li>
        <li>
          Post content in the community that identifies another member, or share what you read there
          outside the community.
        </li>
        <li>Impersonate anyone, or misrepresent your affiliation with a person or organisation.</li>
        <li>
          Attempt to extract our prompts, model weights, or training data, or use the Service to
          build a competing model.
        </li>
        <li>
          Scrape, crawl, or use automated means to access the Service beyond a normal personal use
          pattern.
        </li>
        <li>
          Interfere with the Service&apos;s security, bypass rate limits or captcha, or probe for
          vulnerabilities without written permission.
        </li>
        <li>Resell, sublicense, or provide the Service to third parties.</li>
      </ul>
      <p>
        We may suspend or terminate an account that breaches this section, without refund of a
        subscription where the breach is serious. That is the one money consequence of conduct, and
        section 5a sets out the limit of it.
      </p>

      <h2 id="conduct">5a. How you treat other people</h2>
      <p>
        MyVow puts people who need help in contact with people who do difficult, draining work.
        Both sides are owed decency. The following are offences under these Terms, whether aimed at
        a coach, a client, a community member or our own staff:
      </p>
      <ul>
        <li>Abuse, bullying, insults, name-calling, or threats of any kind.</li>
        <li>Stalking, or persistent unwanted contact after being asked to stop.</li>
        <li>Provoking or inciting someone, including to get a reaction you can report.</li>
        <li>
          Knowingly false accusations, and lying about what was agreed, delivered or said.
        </li>
        <li>
          Antisemitic, racist, tribal or ethnic abuse, and hatred directed at anyone&apos;s faith,
          nationality or background.
        </li>
        <li>Anything else unworthy of a working partnership between two people.</li>
      </ul>
      <p>
        <strong>What this costs you is your place here.</strong> Depending on what happened, a
        person at MyVow may give you a warning, restrict what you can do, or remove you from the
        Service. A human being decides it, every time, and we will tell you what we decided and
        why.
      </p>
      <p>
        <strong>What it never does is change who gets the money.</strong> A report about conduct has
        no bearing on a refund, a dispute between a buyer and a seller, or a payout, and a decision
        about money does not take conduct into account. The two are kept apart deliberately: if
        behaviour could void a refund, an accusation would become a bargaining chip in every
        disagreement &mdash; a seller losing a claim would have reason to report the buyer, and a
        buyer who wanted free work would have reason to provoke a reply they could report. Disputes
        are decided on the evidence of the work, under our{' '}
        <Link href="/refund">Refund Policy</Link>, and nothing else.
      </p>
      <p>
        Nothing in this section is applied automatically. No system here forfeits anyone&apos;s
        money, or blocks anyone, because software judged their words.
      </p>

      <h2 id="your-content">6. Your content</h2>
      <p>
        You keep ownership of everything you write — journal entries, messages, community posts. You
        grant us a limited, worldwide, royalty-free licence to host, store, transmit and display
        that content <em>solely</em> to operate the Service for you, to moderate the community, and
        to meet our safety obligations. That licence ends when you delete the content or your
        account, except where we must retain a record by law.
      </p>
      <p>
        We do not use your content to train our models unless you have separately consented, as
        described in the <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <h2 id="our-content">7. Our content</h2>
      <p>
        The Service, its software, design, text, and the ChatRestore model are owned by us or our
        licensors and protected by intellectual property law. We grant you a personal,
        non-exclusive, non-transferable, revocable licence to use the Service for your own
        non-commercial purposes. Nothing else is granted.
      </p>

      <h2 id="subscriptions">8. Subscriptions and payment</h2>
      <h3>8.1 Plans</h3>
      <p>
        The Service offers a free tier and paid subscription plans. Current plans and prices are
        shown on the <Link href={chatrestoreSiteHref('/pricing')}>ChatRestore pricing page</Link> and are the prices that
        apply at the moment you subscribe.
      </p>
      <h3>8.2 Billing</h3>
      <ul>
        <li>Paid plans renew automatically each billing period until cancelled.</li>
        <li>
          You authorise us and our payment processor to charge your payment method at each renewal.
        </li>
        <li>Prices are stated inclusive or exclusive of tax as shown at checkout.</li>
        <li>
          If a payment fails we may retry it, and may suspend paid features until payment succeeds.
        </li>
      </ul>
      <h3>8.3 Price changes</h3>
      <p>
        We may change prices. We will give you at least 30 days&apos; notice by email before a change
        affects your renewal, and you may cancel before it takes effect.
      </p>
      <h3>8.3a Taxes</h3>
      <p>
        Prices are exclusive of tax unless stated otherwise at checkout. Where we are required to
        collect VAT, GST, sales tax or an equivalent, it is added at the rate applicable to your
        billing location and shown before you confirm.
      </p>

      <h3>8.3b Free tier, trials, and downgrades</h3>
      <ul>
        <li>
          The free tier is a standing offer, not a trial. We may change its limits with 30
          days&apos; notice, but the safety pipeline and crisis escalation will never sit behind a
          paywall.
        </li>
        <li>
          Downgrading takes effect at the end of your current paid period. You keep paid features
          until then.
        </li>
        <li>
          After a downgrade, content created under a paid plan remains yours and remains readable,
          even where you can no longer create more of it.
        </li>
      </ul>

      <h3>8.4 Cancellation</h3>
      <p>
        You may cancel at any time from your settings page. Cancellation stops future renewals; your
        paid access continues until the end of the period you have already paid for. Refunds are
        governed by our <Link href="/refund">Refund Policy</Link>.
      </p>

      <h2 id="coaches">9. Coaches and third-party practitioners</h2>
      <p>
        Coaches on {LEGAL.product} are independent practitioners, not our employees. We facilitate
        the introduction and handle payment; we do not supervise the coaching relationship or
        guarantee any outcome. Any agreement about sessions is between you and the coach. We are not
        liable for a coach&apos;s acts or omissions, though we will act on credible complaints.
      </p>

      <h2 id="availability">10. Availability</h2>
      <p>
        We aim to keep the Service available but do not guarantee uninterrupted access. We may
        suspend it for maintenance, and we may change or discontinue features. Where a change
        materially reduces what a paid plan offers, you may cancel and receive a pro-rata refund for
        the unused portion.
      </p>

      <h2 id="warranties">11. Disclaimer of warranties</h2>
      <p>
        To the fullest extent permitted by law, the Service is provided <strong>&ldquo;as is&rdquo;</strong> and{' '}
        <strong>&ldquo;as available&rdquo;</strong>, without warranties of any kind, express or
        implied, including merchantability, fitness for a particular purpose, and non-infringement.
        We do not warrant that ChatRestore&apos;s output is accurate, complete, or suitable for your
        situation.
      </p>
      <p>
        Nothing in these Terms excludes liability that cannot lawfully be excluded — including
        liability for death or personal injury caused by negligence, or for fraud.
      </p>

      <h2 id="liability">12. Limitation of liability</h2>
      <p>
        To the fullest extent permitted by law, we are not liable for indirect, incidental, special,
        consequential or punitive damages, or for loss of profits, data, goodwill, or any decision
        you take in reliance on ChatRestore&apos;s output.
      </p>
      <p>
        Our total aggregate liability arising out of or relating to the Service is limited to the
        greater of (a) the amount you paid us in the twelve months before the event giving rise to
        the claim, or (b) fifty units of your billing currency.
      </p>
      <p>
        Some jurisdictions do not allow certain limitations; in those places these limits apply only
        as far as the law permits, and your statutory rights as a consumer are unaffected.
      </p>

      <h2 id="indemnity">13. Indemnity</h2>
      <p>
        You agree to indemnify us against claims, losses and reasonable legal costs arising from
        your breach of these Terms, your misuse of the Service, or content you post that infringes
        someone else&apos;s rights.
      </p>

      <h2 id="termination">14. Suspension and termination</h2>
      <p>
        You may close your account at any time from your settings page. We may suspend or terminate
        your access if you breach these Terms, if we are required to by law, or if continuing would
        put another person at risk. Where practical we will tell you why and give you a chance to
        respond. Sections 4a, 6, 7, 11, 12, 13 and 16 survive termination.
      </p>

      <h2 id="changes">15. Changes to these Terms</h2>
      <p>
        We may update these Terms. We will post the revised version here with a new date, and for
        material changes we will email you at least 30 days before they take effect. Continuing to
        use the Service after that constitutes acceptance.
      </p>

      <h2 id="law">16. Governing law and disputes</h2>
      <p>
        These Terms are governed by the laws of <strong>{LEGAL.jurisdiction}</strong>, and the courts
        of {LEGAL.jurisdiction} have exclusive jurisdiction — except that if you are a consumer
        resident elsewhere, you keep the benefit of any mandatory protections and the right to bring
        proceedings in your own country.
      </p>
      <p>
        Before starting formal proceedings, please contact <strong>{LEGAL.supportContact}</strong>.
        Most disputes can be resolved quickly this way.
      </p>

      <h2 id="your-data">16a. Your data and this agreement</h2>
      <p>
        Our handling of personal data is governed by the{' '}
        <Link href="/privacy">Privacy Policy</Link>, which forms part of these Terms. In summary:
        you may export everything we hold at any time; deleting your account removes your personal
        content and anonymises your record; and records we are legally required to retain are kept
        with your personal details stripped out.
      </p>

      <h2 id="infringement">16b. Copyright and takedown</h2>
      <p>
        If you believe content on the Service infringes your copyright, write to{' '}
        <strong>{LEGAL.supportContact}</strong> with: identification of the work, the location of
        the material, your contact details, a statement that you believe in good faith the use is
        unauthorised, and a statement that your notice is accurate. We will investigate promptly and
        remove infringing material where the claim is substantiated. We terminate the accounts of
        repeat infringers.
      </p>

      <h2 id="force-majeure">16c. Events beyond our control</h2>
      <p>
        Neither party is liable for failure to perform caused by an event beyond its reasonable
        control — including outages at an infrastructure provider, network failure, natural
        disaster, or government action. This does not excuse any obligation to pay amounts already
        due, and where such an event materially prevents us from providing the Service for a
        prolonged period, you may cancel and receive a pro-rata refund.
      </p>

      <h2 id="general">17. General</h2>
      <ul>
        <li>
          If a provision is found unenforceable, the rest stays in force and the provision is applied
          as closely as possible to its original intent.
        </li>
        <li>Our failure to enforce a right is not a waiver of it.</li>
        <li>You may not assign this agreement; we may assign it as part of a business transfer.</li>
        <li>
          These Terms, together with the <Link href="/privacy">Privacy Policy</Link>, the{' '}
          <Link href="/license">License</Link>, the{' '}
          <Link href="/responsible-ai">Responsible AI Policy</Link> and the{' '}
          <Link href="/refund">Refund Policy</Link>, are the entire agreement between us.
        </li>
      </ul>

      <h2 id="website">18. Using this website</h2>
      <p>
        This section governs the {LEGAL.product} website and its product sites, including the
        ChatRestore and Matrimony+ sites on our subdomains (the &ldquo;Site&rdquo;). It applies
        whether or not you hold an account, and you accept it by using the Site. Where you do hold
        an account and this section overlaps with sections 1 to 17, those sections prevail.
      </p>

      <h3>18.1 What you may do</h3>
      <p>
        You may read the Site, print or save pages for your own reference, and share links to it.
        You may quote short extracts with attribution to {LEGAL.product} and a link to the page you
        took them from. That is a courtesy you need no permission for; everything beyond it does.
      </p>

      <h3>18.2 What you may not do</h3>
      <ul>
        <li>
          Copy, republish, mirror, frame or redistribute substantial parts of the Site, or present
          it as your own.
        </li>
        <li>
          Scrape or crawl the Site, or use automated means to collect its content, beyond the
          ordinary reading a browser does. This includes collecting it to train or evaluate a
          machine-learning model, which we do not permit and which no robots file on this Site
          should be read as allowing.
        </li>
        <li>
          Probe, scan or test the security of the Site, bypass a rate limit, a captcha or an access
          gate, or attempt to reach a page you have not been given access to. Responsible
          disclosure is welcome and is covered by 18.7.
        </li>
        <li>Interfere with the Site&apos;s operation, or place an unreasonable load on it.</li>
        <li>
          Use the Site, or anything taken from it, to build a competing product, or to represent an
          affiliation with us that does not exist.
        </li>
      </ul>

      <h3>18.3 Our content and our marks</h3>
      <p>
        The Site, its design, text, images and the structure of its published material are owned by
        us or our licensors and protected by copyright. &ldquo;{LEGAL.product}&rdquo;,
        &ldquo;ChatRestore&rdquo; and &ldquo;Matrimony+&rdquo; are our marks. Nothing on the Site
        grants you a licence to use them, and 18.1 is the full extent of what you may do without
        asking. What a paying customer may do is set out in the{' '}
        <Link href="/license">License</Link>.
      </p>
      <p>
        Scripture quoted across the Site and inside ChatRestore is the{' '}
        <strong>World English Bible</strong>, which is in the public domain. We quote no
        copyright-restricted translation. Third-party names and marks that appear on the Site belong
        to their owners and are used to identify them, not to imply a relationship.
      </p>

      <h3>18.4 The Site is not advice</h3>
      <p>
        Everything published here &mdash; articles, programme descriptions, the model card, teaching
        material &mdash; is general information. It is not therapy, medical advice, legal advice or
        financial advice, and reading it creates no professional relationship between us.
      </p>
      <p>
        <strong>
          If you are in immediate danger, or you are considering harming yourself or someone else,
          contact your local emergency number or a crisis line now.
        </strong>{' '}
        The Site is not monitored in real time and must never be relied on as a route to emergency
        help.
      </p>

      <h3>18.5 Funding material and forward-looking statements</h3>
      <p>
        Parts of this Site describe what we intend to build, what we are raising to build it, and
        how we expect the product to perform. Those pages &mdash; including the ChatRestore funding
        pages and the investor deck &mdash; are published for information only.
      </p>
      <p>
        <strong>
          Nothing on this Site is an offer to sell, or a solicitation of an offer to buy, any
          security.
        </strong>{' '}
        No offer will be made except through documents delivered directly to an eligible investor,
        and any such offer is governed by those documents and not by anything published here.
      </p>
      <p>
        Forward-looking statements &mdash; roadmaps, projections, timelines, planned capabilities
        &mdash; describe what we currently intend. They are not promises, they rest on assumptions
        that may prove wrong, and we are under no obligation to update them. Where a page marks a
        capability as <em>planned</em> or <em>in development</em>, it is not available and you must
        not buy on the strength of it.
      </p>
      <p>
        <strong>Published measurements.</strong> The ChatRestore model card publishes benchmark and
        safety-evaluation figures. Where a figure is marked provisional, it is a placeholder
        describing the shape of the evaluation rather than a result we have measured, and the page
        says so on its face. No independent third-party verification of our evaluations has been
        carried out. Our <Link href="/responsible-ai">Responsible AI Policy</Link> explains how we
        report them.
      </p>

      <h3>18.6 Links, third-party material, availability and accuracy</h3>
      <p>
        The Site links to pages we do not control &mdash; a coach&apos;s own site, a payment
        provider, a crisis line, a third party we have cited. We link them because they are useful,
        not because we have audited them, and we are not responsible for their content or their
        privacy practices. Material submitted by someone other than us &mdash; a coach&apos;s
        profile, a community post, a review &mdash; is that person&apos;s, not ours. We moderate,
        but we do not endorse it.
      </p>
      <p>
        We try to keep the Site accurate and available, and we do not guarantee either. Pages may be
        out of date, a price shown here may have changed, and we may alter or withdraw any page
        without notice. Where a price matters, the price that applies is the one shown at checkout.
        To the fullest extent permitted by law the Site is provided{' '}
        <strong>&ldquo;as is&rdquo;</strong>, on the same basis and subject to the same limits as
        sections 11 and 12.
      </p>

      <h3>18.7 Reporting a problem with the Site</h3>
      <ul>
        <li>
          <strong>Copyright:</strong> as set out in 16b.
        </li>
        <li>
          <strong>Security.</strong> If you find a vulnerability, report it to{' '}
          <strong>{LEGAL.supportContact}</strong> before disclosing it anywhere else, and give us a
          reasonable chance to fix it. Do not access another person&apos;s data, degrade the
          service, or run a test that could harm a member in order to demonstrate a finding. We will
          not pursue a researcher who follows this.
        </li>
        <li>
          <strong>Anything else:</strong> mistakes, broken pages and complaints,{' '}
          <Link href="/contact">contact us</Link>.
        </li>
      </ul>

      <h2 id="directory">19. The other policies</h2>
      <p>
        These Terms are one of six documents. Each of the others decides something this one does
        not, so here is which answers what:
      </p>
      <dl>
        <div>
          <dt>
            <Link href="/license">
              <strong>License</strong>
            </Link>
          </dt>
          <dd>
            What you may do with what we sell: the grant on individual plans, how seats and church
            plans work, what no plan includes, who owns the model output, and the third-party
            licences underneath. Section 7 above grants the licence; this is the detail of it.
          </dd>
        </div>
        <div>
          <dt>
            <Link href="/privacy">
              <strong>Privacy Policy</strong>
            </Link>
          </dt>
          <dd>
            Everything we collect and why, our legal basis for each purpose, our sub-processors,
            international transfers, retention, security, automated decision-making, and your rights
            with the timescales we answer in. Its annexe is the HIPAA Notice of Privacy Practices
            for care with a licensed clinical therapist.
          </dd>
        </div>
        <div>
          <dt>
            <Link href="/cookie-preferences">
              <strong>Cookie Preferences</strong>
            </Link>
          </dt>
          <dd>
            Every cookie we set, which of them you can refuse, and the control that does it. We run
            no analytics, advertising or cross-site tracking cookies.
          </dd>
        </div>
        <div>
          <dt>
            <Link href="/responsible-ai">
              <strong>Responsible AI Policy</strong>
            </Link>
          </dt>
          <dd>
            How ChatRestore is built and what is not built yet, what the safety layer does, what the
            model is never allowed to decide, what we do and do not train on, how we report
            evaluations, and how to report a harmful response.
          </dd>
        </div>
        <div>
          <dt>
            <Link href="/refund">
              <strong>Refund Policy</strong>
            </Link>
          </dt>
          <dd>
            When money comes back, how a dispute between a buyer and a seller is decided, and the
            evidence it is decided on.
          </dd>
        </div>
      </dl>

      <h2 id="mailboxes">20. Which mailbox to write to</h2>
      <table>
        <thead>
          <tr>
            <th>What you need</th>
            <th>Where to write</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              A privacy request &mdash; access, correction, deletion, a copy of your data, or human
              review of an automated classification
            </td>
            <td>
              <strong>{COMPANY.privacyEmail}</strong>
            </td>
          </tr>
          <tr>
            <td>A HIPAA privacy complaint about clinical care on MyVow</td>
            <td>
              <strong>{COMPANY.privacyEmail}</strong>
            </td>
          </tr>
          <tr>
            <td>A copyright or takedown notice</td>
            <td>
              <strong>{COMPANY.supportEmail}</strong>
            </td>
          </tr>
          <tr>
            <td>A security vulnerability, before you disclose it anywhere else</td>
            <td>
              <strong>{COMPANY.supportEmail}</strong>
            </td>
          </tr>
          <tr>
            <td>A harmful or unsafe ChatRestore response</td>
            <td>
              <strong>{COMPANY.supportEmail}</strong>
            </td>
          </tr>
          <tr>
            <td>Licensing &mdash; seats, a church plan, or permission beyond the License</td>
            <td>
              <strong>{COMPANY.supportEmail}</strong>
            </td>
          </tr>
          <tr>
            <td>A refund, or a dispute about work delivered</td>
            <td>
              <strong>{COMPANY.supportEmail}</strong>
            </td>
          </tr>
          <tr>
            <td>Anything else</td>
            <td>
              <Link href="/contact">The contact form</Link>
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        Before starting formal proceedings, please write to <strong>{COMPANY.supportEmail}</strong>.
        Most disputes are resolved that way, and section 16 asks for it first. It is a request, not
        a waiver: nothing here takes away a right you have under the law where you live, including
        the right to complain to your data protection supervisory authority or to bring proceedings
        in your own country.
      </p>

      <h2 id="contact">21. Contact</h2>
      <p>
        {LEGAL.legalName}
        <br />
        {LEGAL.address}
        <br />
        {LEGAL.supportContact}
      </p>
      <p>
        {COMPANY.legalName} is a {COMPANY.entityType}, registered at {COMPANY.address.formatted}.
        Telephone: {COMPANY.phone.display}. A Delaware public benefit corporation is
        mission-locked: the board is required by statute to weigh the stated public benefit
        alongside shareholder return.
      </p>
    </LegalPage>
  )
}
