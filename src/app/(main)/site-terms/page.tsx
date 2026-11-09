import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'

/**
 * Terms for the public website, as distinct from the service agreement.
 *
 * Why this is a second document and not more sections bolted onto /terms:
 * /terms is the contract with an account holder -- eligibility, subscriptions,
 * billing, the licence, the safety conditions a member accepts. Most people who
 * read this site never create an account. They read the blog, the model card
 * and the funding deck, and nothing in /terms applies to them because they have
 * accepted nothing. What governs them is this: what they may do with the pages,
 * what the pages are not, and the disclaimers the pages need.
 *
 * The securities disclaimer in section 7 is the reason this page could not
 * wait. /chatrestore-funding and /chatrestore-funding/deck are public pages
 * carrying a raise narrative and forward-looking figures, and the model card at
 * chatrestore.<host>/model publishes benchmark numbers that are still
 * placeholders. A public page of that kind without a stated disclaimer is the
 * exposure, not the page.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/site-terms') },
  title: 'Site Terms · MyVow',
  description:
    'The terms for using the MyVow website: what you may do with these pages, what they are and are not, and the disclaimers that apply to our published material.',
}

export default function SiteTermsPage() {
  return (
    <LegalPage
      selfHref="/site-terms"
      title="Site Terms"
      subtitle="The terms for reading and using this website. If you hold a MyVow account, the Terms & Conditions govern the service itself — these cover the pages."
    >
      <h2 id="scope">1. What these terms cover</h2>
      <p>
        These Site Terms govern your use of the {LEGAL.product} website and its product sites,
        including the ChatRestore and Matrimony+ sites on our subdomains (together, the
        &ldquo;Site&rdquo;). They apply whether or not you hold an account, and you accept them by
        using the Site.
      </p>
      <p>
        They are deliberately narrower than our{' '}
        <Link href="/terms">Terms &amp; Conditions</Link>, which are the agreement between us and an
        account holder and which cover eligibility, the service itself, safety conditions,
        subscriptions and billing. Where the two overlap for an account holder, the Terms &amp;
        Conditions prevail.
      </p>
      <p>Alongside these Site Terms:</p>
      <ul>
        <li>
          Our <Link href="/privacy">Privacy Policy</Link> and{' '}
          <Link href="/cookie-preferences">Cookie Preferences</Link> describe what we collect from a
          visitor.
        </li>
        <li>
          Our <Link href="/license">License</Link> sets out what you may do with what we sell.
        </li>
        <li>
          Our <Link href="/responsible-ai">Responsible AI Policy</Link> governs ChatRestore and its
          output.
        </li>
      </ul>

      <h2 id="who-we-are">2. Who publishes this Site</h2>
      <p>
        The Site is published by <strong>{COMPANY.legalName}</strong>, a{' '}
        {COMPANY.entityType}, at {COMPANY.address.formatted}. General enquiries:{' '}
        <strong>{COMPANY.supportEmail}</strong>. Telephone: {COMPANY.phone.display}.
      </p>

      <h2 id="permitted-use">3. What you may do</h2>
      <p>
        You may read the Site, print or save pages for your own reference, and share links to it.
        You may quote short extracts with attribution to {LEGAL.product} and a link to the page you
        took them from. That is a courtesy you need no permission for; everything beyond it does.
      </p>

      <h2 id="restrictions">4. What you may not do</h2>
      <p>You agree not to:</p>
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
          disclosure is welcome and is covered by section 11.
        </li>
        <li>
          Interfere with the Site&apos;s operation, or place an unreasonable load on it.
        </li>
        <li>
          Use the Site, or anything taken from it, to build a competing product, or to represent an
          affiliation with us that does not exist.
        </li>
        <li>Use our name, logo or marks in a way that suggests we endorse you (section 5).</li>
      </ul>

      <h2 id="ip">5. Our content and our marks</h2>
      <p>
        The Site, its design, text, images, and the structure of its published material are owned by
        us or our licensors and are protected by copyright. &ldquo;{LEGAL.product}&rdquo;,
        &ldquo;ChatRestore&rdquo; and &ldquo;Matrimony+&rdquo; are our marks. Nothing on the Site
        grants you a licence to use them, and section 3 is the full extent of what you may do
        without asking.
      </p>
      <p>
        Scripture quoted across the Site and inside ChatRestore is the{' '}
        <strong>World English Bible</strong>, which is in the public domain. We quote no
        copyright-restricted translation. Third-party names and marks that appear on the Site belong
        to their owners and are used to identify them, not to imply a relationship.
      </p>

      <h2 id="no-advice">6. The Site is not advice</h2>
      <p>
        Everything published here &mdash; articles, programme descriptions, the model card, teaching
        material &mdash; is general information. It is not therapy, medical advice, legal advice, or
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

      <h2 id="forward-looking">7. Funding material and forward-looking statements</h2>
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

      <h2 id="third-party">8. Links and third-party material</h2>
      <p>
        The Site links to pages we do not control &mdash; a coach&apos;s own site, a payment
        provider, a crisis line, a third party we have cited. We link them because they are useful,
        not because we have audited them, and we are not responsible for their content or their
        privacy practices. Follow them at your own discretion.
      </p>
      <p>
        Material submitted by someone other than us &mdash; a coach&apos;s profile, a community
        post, a review &mdash; is that person&apos;s, not ours. We moderate, but we do not endorse
        it.
      </p>

      <h2 id="availability">9. Availability and accuracy</h2>
      <p>
        We try to keep the Site accurate and available, and we do not guarantee either. Pages may be
        out of date, a price shown here may have changed, and we may alter or withdraw any page
        without notice. Where a price matters, the price that applies is the one shown at checkout.
      </p>
      <p>
        To the fullest extent permitted by law, the Site is provided{' '}
        <strong>&ldquo;as is&rdquo;</strong> and <strong>&ldquo;as available&rdquo;</strong>, without
        warranties of any kind, and we are not liable for loss arising from your reliance on
        anything published here. Nothing in this section excludes liability that cannot lawfully be
        excluded, including liability for death or personal injury caused by negligence, or for
        fraud. If you hold an account, the limits in section 12 of the{' '}
        <Link href="/terms">Terms &amp; Conditions</Link> apply to the service.
      </p>

      <h2 id="privacy">10. Privacy and cookies</h2>
      <p>
        Reading the Site sets only the cookies needed to serve it and, if you sign in, to keep you
        signed in. We run no advertising or cross-site tracking cookies, which is why you are not
        asked to dismiss a banner. The full inventory is on the{' '}
        <Link href="/cookie-preferences">Cookie Preferences</Link> page, and what we do with
        personal data is in the <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <h2 id="reporting">11. Reporting a problem</h2>
      <ul>
        <li>
          <strong>Copyright.</strong> If you believe something on the Site infringes your copyright,
          write to <strong>{COMPANY.supportEmail}</strong> with the detail listed in section 16b of
          the <Link href="/terms">Terms &amp; Conditions</Link>. We investigate promptly and remove
          infringing material where the claim is substantiated.
        </li>
        <li>
          <strong>Security.</strong> If you find a vulnerability, report it to{' '}
          <strong>{COMPANY.supportEmail}</strong> before disclosing it anywhere else, and give us a
          reasonable chance to fix it. Do not access another person&apos;s data, degrade the service,
          or run a test that could harm a member in order to demonstrate a finding. We will not
          pursue a researcher who follows this.
        </li>
        <li>
          <strong>Anything else.</strong> Mistakes, broken pages and complaints:{' '}
          <Link href="/contact">contact us</Link>.
        </li>
      </ul>

      <h2 id="changes">12. Changes to these terms</h2>
      <p>
        We may revise these Site Terms. The current version is always the one posted here, dated at
        the top, and it applies to your use of the Site from the moment it is posted. Material
        changes to the <Link href="/terms">Terms &amp; Conditions</Link> are notified to account
        holders by email, as that document sets out.
      </p>

      <h2 id="law">13. Governing law</h2>
      <p>
        These Site Terms are governed by the laws of <strong>{LEGAL.jurisdiction}</strong>. If you
        are a consumer resident elsewhere, you keep the benefit of any mandatory protections of your
        own country&apos;s law and the right to bring proceedings there.
      </p>

      <h2 id="contact">14. Contact</h2>
      <p>
        {COMPANY.legalName}
        <br />
        {COMPANY.address.formatted}
        <br />
        {COMPANY.supportEmail}
      </p>
    </LegalPage>
  )
}
