import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'

/**
 * The consumer half of the contract.
 *
 * Why split a working set of Terms at all. /terms is one document for
 * everybody, and "everybody" now includes a church buying two hundred seats
 * and a school district buying forty. Those buyers need confidentiality,
 * order forms, invoicing and an indemnity; a person paying $29 a month needs
 * cancellation, renewal notice, refunds and their statutory rights. Written
 * as one document, each audience reads clauses that were drafted for the
 * other, and the consumer-protection clauses quietly end up applying to a
 * negotiated commercial deal.
 *
 * So the split is by audience, not by subject, and /terms stays the common
 * base: this page and /commercial-terms each say which audience they govern,
 * state their precedence over the base, and change only what differs. Nothing
 * here restates a clause of /terms that is already right for a consumer --
 * duplicated contract text is how two documents start disagreeing.
 *
 * What this page must never do is take a right away. Section 10 is written so
 * that every limit in it yields to mandatory consumer law, which is also why
 * there is no arbitration clause or class-action waiver anywhere in it: /terms
 * does not impose one, and adding one on the page addressed to consumers would
 * be the single most hostile thing in the whole legal set.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/consumer-terms') },
  title: 'Terms of Service: Consumer · MyVow',
  description:
    'The agreement for an individual using MyVow or ChatRestore for themselves: your account, billing and auto-renewal, cancelling, refunds, your content, and the statutory rights nothing here can take away.',
}

export default function ConsumerTermsPage() {
  return (
    <LegalPage
      selfHref="/consumer-terms"
      title="Terms of Service: Consumer"
      subtitle="For a person using MyVow for themselves. It sits on top of the Terms & Conditions and changes the parts that should read differently for a consumer — chiefly billing, cancelling, and your statutory rights."
    >
      <h2 id="which">1. Which agreement applies to you</h2>
      <p>These terms are for you if you are an individual using {LEGAL.product} for yourself:</p>
      <ul>
        <li>a free account, a ChatRestore subscription, or a Matrimony+ membership;</li>
        <li>a course, a download, or anything bought from the shop for your own use;</li>
        <li>a session booked with a coach or counsellor through the platform.</li>
      </ul>
      <p>They are not for you, and a different document governs, if:</p>
      <ul>
        <li>
          an organisation is paying — a church, ministry, practice, employer or charity buying
          seats or a plan. The <Link href="/commercial-terms">Commercial Terms</Link> apply.
        </li>
        <li>
          a US school or district is the customer. The <Link href="/k12-terms">US K-12 Terms</Link>{' '}
          and the <Link href="/k12-dpa">US K-12 Data Processing Agreement</Link> apply.
        </li>
      </ul>
      <p>
        If an organisation gave you your seat, your own use is still bound by these terms and by the{' '}
        <Link href="/usage-policy">Usage Policy</Link>, and the organisation&apos;s agreement
        governs the commercial relationship between it and us.
      </p>

      <h2 id="relationship">2. How this fits with the Terms &amp; Conditions</h2>
      <p>
        Your agreement with us is the <Link href="/terms">Terms &amp; Conditions</Link>, together
        with this page, the <Link href="/usage-policy">Usage Policy</Link>, the{' '}
        <Link href="/license">License</Link>, the <Link href="/refund">Refund Policy</Link> and the{' '}
        <Link href="/privacy">Privacy Policy</Link>. This page does not replace the Terms &amp;
        Conditions; it changes and adds to them for consumers.
      </p>
      <p>
        <strong>Where this page and the Terms &amp; Conditions conflict, and you are a consumer,
        this page governs.</strong> Everything in the Terms &amp; Conditions that this page does not
        touch continues to apply unchanged.
      </p>

      <h2 id="account">3. Your account</h2>
      <p>
        You must be 18 or over. One person, one account: your login is yours, and a second factor —
        a six-digit code emailed to you — is required before a dashboard can be reached. We will
        never ask you for that code.
      </p>
      <p>
        You can close your account from your settings page at any time. Deleting your account
        removes your personal content and anonymises your record, as set out in the{' '}
        <Link href="/privacy">Privacy Policy</Link>; records we are legally required to keep are
        retained with your personal details stripped out.
      </p>

      <h2 id="what-it-is">4. What you are buying</h2>
      <p>
        Access to a hosted service, not software, and not professional services. What the licence
        covers is on the <Link href="/license">License</Link> page. What ChatRestore is and is not —
        not therapy, not a diagnosis, not legal advice, not an emergency service — is section 4 of
        the <Link href="/terms">Terms &amp; Conditions</Link> and the{' '}
        <Link href="/responsible-ai">Responsible AI Policy</Link>, and nothing you pay changes it.
      </p>
      <p>
        Where you book a coach or counsellor through the platform, your contract for that session is
        with the practitioner. We are not a party to it and do not supervise their professional
        judgement.
      </p>

      <h2 id="billing">5. Subscriptions, renewal and price changes</h2>
      <ul>
        <li>
          <strong>Paid plans renew automatically</strong> at the end of each billing period until
          you cancel, and you authorise us and our payment processor to charge your payment method
          at each renewal.
        </li>
        <li>
          <strong>Cancel from your settings page</strong> at any time, without having to call or
          email anyone. Cancellation stops future renewals; your access continues to the end of the
          period you have already paid for.
        </li>
        <li>
          <strong>Price changes are notified before they take effect</strong>, and you may cancel
          before the new price is charged. A price change never applies retrospectively to a period
          you have already paid for.
        </li>
        <li>
          <strong>Failed payments.</strong> If a renewal payment fails we may retry it and may
          suspend paid features until it succeeds. We will not quietly convert the balance into a
          debt collection matter without telling you.
        </li>
        <li>
          <strong>Taxes.</strong> Prices are shown inclusive or exclusive of tax as stated at
          checkout; any sales tax or VAT due is charged as the law requires.
        </li>
      </ul>

      <h2 id="cancellation">6. Cooling-off and refunds</h2>
      <p>
        The <Link href="/refund">Refund Policy</Link> is the detailed document and it governs. In
        summary:
      </p>
      <ul>
        <li>
          <strong>Where you have a statutory right to withdraw</strong> — for example the 14-day
          right to cancel a distance contract available to consumers in the UK and the EU — you
          keep it. We will not ask you to waive it as a condition of buying, and where you ask us to
          begin supplying digital content immediately within that period, we will tell you what
          effect that has on the right before you agree to it.
        </li>
        <li>
          <strong>Automatic renewal laws.</strong> Where you live in a US state with renewal-notice
          and easy-cancellation requirements — California among them — those apply and our
          cancellation flow is built to satisfy them.
        </li>
        <li>
          <strong>If we materially reduce what a paid plan offers</strong>, or the service is
          unavailable for a prolonged period, you may cancel and receive a pro-rata refund.
        </li>
        <li>
          A suspension for breach of the <Link href="/usage-policy">Usage Policy</Link> does not
          earn a refund of the remaining term.
        </li>
      </ul>

      <h2 id="your-content">7. Your content, and your conversations</h2>
      <p>
        What you write stays yours. You grant us only the permission we need to operate the service
        for you — to store it, process it, show it back to you, and transmit it to the model
        provider that generates your response.
      </p>
      <p>
        <strong>Training.</strong> We use conversation data to improve our own model only where you
        have given consent, and it is stripped of identifying details first. You can withdraw that
        consent at any time without losing access to anything. Where a third-party model provider
        generates a response, they are contractually prohibited from training their general-purpose
        models on your messages. The detail is in section 5 of the{' '}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>
      <p>
        <strong>Safety review is not optional.</strong> Where a message triggers a crisis
        classification or an escalation, our safety team sees it. That is the point of the safety
        layer, and it operates whether or not you have consented to anything else.
      </p>
      <p>
        <strong>Output.</strong> As between you and us, what ChatRestore writes in response to you
        is yours to use for your own purposes, subject to the{' '}
        <Link href="/license">License</Link> and the <Link href="/usage-policy">Usage Policy</Link>.
      </p>

      <h2 id="feedback">8. Feedback</h2>
      <p>
        Thumbs up, thumbs down, and anything you send us about how the product should work: we may
        use it to improve the service without owing you payment for it. It is not confidential
        unless you tell us it is, and we will not attribute it to you publicly without asking.
      </p>

      <h2 id="availability">9. Availability and changes</h2>
      <p>
        We may change features, and we may stop offering part of the service. Where a change
        materially reduces what your paid plan offers, section 6 applies. We aim to keep the service
        available and do not promise uninterrupted access; it is a pre-launch product and we would
        rather say that than imply a guarantee we cannot hold.
      </p>

      <h2 id="ending">10. Ending the agreement</h2>
      <p>
        You can stop at any time by cancelling and, if you wish, deleting your account. We may
        suspend or end your access for a breach of these terms or the{' '}
        <Link href="/usage-policy">Usage Policy</Link>, and we will tell you why unless telling you
        would put someone at risk. Where we end your access for reasons that are not your fault, we
        refund the unused part of what you paid.
      </p>

      <h2 id="liability">11. Liability, and what cannot be limited</h2>
      <p>
        The disclaimers and the limitation of liability in sections 11 and 12 of the{' '}
        <Link href="/terms">Terms &amp; Conditions</Link> apply, with this overriding
        qualification, which governs over anything that contradicts it anywhere in our documents:
      </p>
      <ul>
        <li>
          <strong>Nothing excludes or limits our liability</strong> for death or personal injury
          caused by our negligence, for fraud or fraudulent misrepresentation, or for anything else
          that cannot lawfully be excluded or limited.
        </li>
        <li>
          <strong>Your statutory rights as a consumer are unaffected.</strong> If a term of ours is
          less generous than a right you have under the law where you live, the law wins and that
          term does not apply to you.
        </li>
        <li>
          <strong>We do not exclude liability for failing to provide the service with reasonable
          care and skill</strong> where the law of your country requires it.
        </li>
      </ul>

      <h2 id="disputes">12. Complaints and disputes</h2>
      <p>
        Please write to <strong>{COMPANY.supportEmail}</strong> first — most things are resolved
        there, and we would rather fix it than argue about it.
      </p>
      <p>
        These terms are governed by the laws of <strong>{LEGAL.jurisdiction}</strong>. If you are a
        consumer resident elsewhere, you keep the benefit of the mandatory consumer protections of
        your own country and the right to bring proceedings there. <strong>There is no arbitration
        clause and no class-action waiver</strong> in these terms, and you do not give up the right
        to go to court by agreeing to them.
      </p>
      <p>
        You may also complain to your data protection supervisory authority about how we handle your
        data, and to any consumer protection body with jurisdiction where you live. Nothing here
        asks you to go through us first.
      </p>

      <h2 id="changes">13. Changes to these terms</h2>
      <p>
        We may update these terms. Material changes are notified before they take effect, and if you
        do not accept a change you may cancel. The rest of the mechanics are section 15 of the{' '}
        <Link href="/terms">Terms &amp; Conditions</Link>.
      </p>

      <h2 id="contact">14. Contact</h2>
      <p>
        {COMPANY.legalName}
        <br />
        {COMPANY.address.line1}, {COMPANY.address.line2}
        <br />
        {COMPANY.address.city}, {COMPANY.address.region} {COMPANY.address.postalCode},{' '}
        {COMPANY.address.country}
        <br />
        {COMPANY.supportEmail} · {COMPANY.phone.display}
      </p>
    </LegalPage>
  )
}
