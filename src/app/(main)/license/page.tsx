import type { Metadata } from 'next'
import Link from 'next/link'
import { chatrestoreSiteHref } from '@/lib/site-urls'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'
import { API_AVAILABLE } from '@/lib/pricing'

/**
 * What a buyer actually gets when they pay us.
 *
 * Section 7 of /terms grants the licence in three lines. That is enough for a
 * contract and not enough for a buyer: it does not say whether a seat can be
 * shared, whether a church plan covers a congregation, who owns what
 * ChatRestore writes, or whether paying for the Enterprise plan gets you the
 * weights. Those are the questions asked before a purchase, and answering them
 * on the pricing page would put commitments somewhere nobody keeps current.
 *
 * Everything priced here is read from src/lib/pricing.ts rather than retyped,
 * and API_AVAILABLE is read rather than described, because the one thing this
 * page must never do is licence something that cannot be bought. The API is
 * not open and the private deployment is not built; a licence page that grants
 * rights in either would be selling them.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/license') },
  title: 'License · MyVow',
  description:
    'The licence you receive when you subscribe to ChatRestore or Matrimony+, buy a seat, a church plan, a course or a download: what it covers, what it excludes, and who owns the output.',
}

export default function LicensePage() {
  return (
    <LegalPage
      selfHref="/license"
      usesEntityDetails={false}
      title="License"
      subtitle="What you may do with what we sell. A MyVow subscription is a licence to use a hosted service — it is not a sale of software, and section 4 is the list of things it does not include."
    >
      <h2 id="scope">1. What this page is</h2>
      <p>
        This License sets out the rights you receive when you pay us, and it forms part of our{' '}
        <Link href="/terms">Terms &amp; Conditions</Link>. Where this page is more specific, this
        page governs; where the two conflict on anything else, the Terms &amp; Conditions prevail.
      </p>
      <p>
        <strong>What we sell is access, not software.</strong> {LEGAL.product} is a hosted service.
        Nothing you buy transfers ownership of any software, model, model weights or content to you,
        and no copy of the model is delivered to you or installed on your systems. Your rights last
        only as long as the plan you bought is active and paid for.
      </p>

      <h2 id="individual">2. Individual plans</h2>
      <p>
        This covers the ChatRestore subscription and the Matrimony+ membership, on every tier
        including the free one. Current plans and prices are on the{' '}
        <Link href={chatrestoreSiteHref('/pricing')}>ChatRestore pricing page</Link>.
      </p>
      <p>
        Subject to these terms, we grant you a <strong>personal, limited, non-exclusive,
        non-transferable, non-sublicensable and revocable</strong> right to access and use the
        Service, and the material we publish inside it, for your own personal and household
        purposes.
      </p>
      <ul>
        <li>
          <strong>One person, one account.</strong> The licence is to you, the named account holder.
          You may not share your credentials, let another person use your account, or hold an
          account on someone else&apos;s behalf.
        </li>
        <li>
          <strong>Your household.</strong> Where a plan offers couples-linked progress, each partner
          needs their own account; the link joins two licences, it does not stretch one across two
          people.
        </li>
        <li>
          <strong>Not for commercial use.</strong> An individual plan does not licence you to use
          the Service to deliver paid services to other people. Practitioners and ministries buy
          seats instead (section 3).
        </li>
        <li>
          <strong>The free tier is licensed on the same terms</strong> as a paid one, within its
          published limits. It is a standing offer, not a trial.
        </li>
      </ul>

      <h2 id="seats">3. Seats, teams, churches and ministries</h2>
      <h3>3.1 Per-seat plans</h3>
      <p>
        The Team, Ministry and Enterprise plans are licensed <strong>per seat</strong>. A seat is one
        named person with their own login. A seat may be reassigned when someone leaves the
        organisation; two people may never share one, and a seat may not be rotated between people
        to cover more of them than you have paid for.
      </p>
      <p>
        The organisation that buys the seats is responsible for its users&apos; compliance with these
        terms, for removing a leaver&apos;s access, and for keeping its seat count honest. Use is
        for the organisation&apos;s own ministry or practice &mdash; not for resale, and not as a
        component of a product you sell.
      </p>
      <h3>3.2 Church plans</h3>
      <p>
        A church plan licenses a congregation&apos;s access up to the member ceiling of the plan,
        for the pastoral care of that congregation. It does not licence the church to offer the
        Service to the public, to a second congregation outside the agreement, or under its own
        brand. <strong>Church billing is not connected yet:</strong> no church can buy online, and
        the plan, the ceiling and the price are confirmed with each church directly before anything
        is licensed.
      </p>
      <h3>3.3 Administrators</h3>
      <p>
        An administrator on an organisation plan can see aggregate safety and escalation reporting.
        An administrator cannot read a member&apos;s conversations or journal, and nothing in an
        organisation plan licenses that. What a plan exposes to an administrator is described in the{' '}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <h2 id="excluded">4. What no plan includes</h2>
      <p>
        These are excluded from every plan, at every price, unless we have signed a separate
        agreement with you that says otherwise:
      </p>
      <ul>
        <li>
          <strong>Model weights, and running the model yourself.</strong> No plan delivers weights,
          a container, or a private deployment. A private VPC or on-premise deployment and
          fine-tuning on your own corpus are marked <em>planned</em> on the pricing page: they are
          not built, and nothing here licenses them.
        </li>
        <li>
          <strong>API access.</strong>{' '}
          {API_AVAILABLE
            ? 'API use is licensed separately under the terms issued with your key.'
            : 'The API is not open. No keys have been issued, the published per-token rates are indicative only, and no plan grants a right to call our models programmatically.'}
        </li>
        <li>
          <strong>Resale and sublicensing.</strong> You may not resell, rent, sublicense,
          white-label, or provide the Service to a third party, whether for money or not.
        </li>
        <li>
          <strong>Building a competing model.</strong> You may not use the Service, its prompts, its
          retrieved material or its output to train, fine-tune, evaluate or improve another
          machine-learning model, or otherwise to build a competing product.
        </li>
        <li>
          <strong>Extraction.</strong> You may not attempt to recover our system prompts, our
          configuration, the Scripture Vault index or any model internals, and you may not scrape or
          automate access beyond ordinary personal use.
        </li>
        <li>
          <strong>Reverse engineering</strong> of the Service, except to the extent that applicable
          law gives you a right we cannot exclude by contract.
        </li>
        <li>
          <strong>Our name and marks.</strong> No plan licenses &ldquo;{LEGAL.product}&rdquo;,
          &ldquo;ChatRestore&rdquo;, &ldquo;Matrimony+&rdquo;, our logos or our brand. You may say
          truthfully that you use {LEGAL.product}; you may not use the marks in your own product
          name, logo or domain, or imply that we endorse or supervise you.
        </li>
      </ul>

      <h2 id="output">5. What you write, and what the model writes</h2>
      <h3>5.1 Your input</h3>
      <p>
        You keep ownership of everything you put in &mdash; messages, journal entries, community
        posts, your organisation&apos;s uploaded material. You grant us only the limited licence
        described in section 6 of the <Link href="/terms">Terms &amp; Conditions</Link>: to host,
        store, transmit and display it in order to run the Service for you, to moderate the
        community, and to meet our safety obligations.
      </p>
      <h3>5.2 Output</h3>
      <p>
        <strong>We claim no ownership of what ChatRestore writes back to you.</strong> As between you
        and us, the output of your sessions is yours, and you may keep it, export it and use it for
        your own purposes.
      </p>
      <p>Three limits are worth stating plainly, because they are not obvious:</p>
      <ul>
        <li>
          <strong>Output is not unique.</strong> Another person asking a similar question may
          receive similar text, and we may return that text to them. You cannot claim exclusivity in
          output, and nothing in this section stops us serving anyone else.
        </li>
        <li>
          <strong>Output can be wrong.</strong> It is not professional advice, and section 4 of the{' '}
          <Link href="/terms">Terms &amp; Conditions</Link> and our{' '}
          <Link href="/responsible-ai">Responsible AI Policy</Link> set out what that means before
          you act on it.
        </li>
        <li>
          <strong>Output carries our restrictions with it.</strong> Owning the text does not licence
          you to do the things section 4 excludes &mdash; in particular, to train a model on it or
          to resell it as a pastoral-care product of your own.
        </li>
      </ul>
      <h3>5.3 Your conversations are not training data unless you opt in</h3>
      <p>
        On no plan, at no price. Our model work uses licensed and public-domain corpora and
        exemplars written by counsellors for the purpose. Anonymised snippets from real sessions are
        considered only where you have separately opted in <em>and</em> a curator has approved them,
        and withdrawing that consent never affects your access. The{' '}
        <Link href="/privacy">Privacy Policy</Link> is the full account, and the{' '}
        <Link href="/responsible-ai">Responsible AI Policy</Link> is the commitment.
      </p>

      <h2 id="downloads">6. Courses, downloads and shop goods</h2>
      <p>
        Courses, workbooks, audio and other downloadable material we sell are licensed, not sold, on
        the same personal and non-transferable basis:
      </p>
      <ul>
        <li>For your own use, and for the members of your household.</li>
        <li>
          No redistribution: you may not upload it elsewhere, share the file, post it in a group, or
          use it to teach a paid class without our written permission.
        </li>
        <li>
          Printing or saving a copy for your own study is fine. Removing a notice or a watermark is
          not.
        </li>
        <li>
          Where access runs for a period, it ends with that period. Where a download is permanent,
          the copy you hold stays usable, but your right to use it still depends on your not having
          breached these terms.
        </li>
      </ul>
      <p>
        Whether a purchase can be refunded is a separate question, answered by the{' '}
        <Link href="/refund">Refund Policy</Link>.
      </p>

      <h2 id="coach-material">7. Material from coaches and churches</h2>
      <p>
        Coaches on {LEGAL.product} are independent practitioners. Where a coach, a counsellor or a
        church gives you material of their own &mdash; a workbook, a recording, a teaching corpus
        &mdash; it is licensed to you by them, on whatever terms they set, and not by us. We are not
        the licensor of it and we make no warranty about it.
      </p>

      <h2 id="third-party">8. What we license from other people</h2>
      <p>
        We are not the origin of everything inside ChatRestore, and the obligations that come with
        those components are worth knowing:
      </p>
      <ul>
        <li>
          <strong>The base model.</strong> ChatRestore is built on{' '}
          <a
            href="https://huggingface.co/Qwen/Qwen3.6-35B-A3B"
            target="_blank"
            rel="noopener noreferrer"
          >
            <strong>Qwen3.6-35B-A3B</strong>
          </a>{' '}
          — one model, no size variants — released by the Qwen team at Alibaba under the{' '}
          <a
            href="https://www.apache.org/licenses/LICENSE-2.0"
            target="_blank"
            rel="noopener noreferrer"
          >
            Apache License 2.0
          </a>
          , and served as hosted inference by Together AI. That licence is permissive: it carries
          no acceptable-use conditions and no naming requirement for derivative work, so what we
          owe is attribution and the licence text, which is what this paragraph is.
        </li>
        <li>
          <strong>Scripture.</strong> The Scripture Vault is the{' '}
          <strong>World English Bible</strong>, which is in the public domain. We quote no
          copyright-restricted translation, and every citation is verified against the text before
          it is shown to you.
        </li>
        <li>
          <strong>Open-source components.</strong> The Service includes open-source software used
          under its own licences, which are unaffected by this page and which continue to govern
          that software. A current list of components and their licences is available on request
          from <strong>{COMPANY.supportEmail}</strong>.
        </li>
      </ul>
      <p>
        Your licence from us does not extend the rights of any third party named here, and it does
        not relieve you of their terms where you deal with them directly.
      </p>

      <h2 id="feedback">9. Feedback</h2>
      <p>
        If you send us an idea, a bug report or a suggestion, we may use it to improve the Service
        without obligation to you and without payment. We do not claim any other right in it, and
        nothing here changes who owns your content under section 5.
      </p>

      <h2 id="term">10. How this licence ends</h2>
      <p>
        The licence runs while your plan is active. It ends when you cancel, when a plan lapses for
        non-payment, or when we suspend or terminate your access under section 14 of the{' '}
        <Link href="/terms">Terms &amp; Conditions</Link>. On ending:
      </p>
      <ul>
        <li>Your right to access the Service stops.</li>
        <li>
          Content you created remains yours, and you can export it. After a downgrade, material
          created on a paid plan stays readable even where you can no longer create more of it.
        </li>
        <li>Sections 4, 5, 8 and 9 survive, because each of them restrains something after access ends.</li>
      </ul>

      <h2 id="changes">11. Changes</h2>
      <p>
        We may revise this License. The current version is the one posted here, dated at the top,
        and for a change that materially reduces what a paid plan licenses we give account holders
        at least 30 days&apos; notice by email, as the{' '}
        <Link href="/terms">Terms &amp; Conditions</Link> require.
      </p>

      <h2 id="contact">12. Questions about licensing</h2>
      <p>
        Seats, a church plan, a private deployment, or permission to use something beyond what this
        page allows: write to <strong>{COMPANY.supportEmail}</strong>.
      </p>
      <p>
        {COMPANY.legalName}
        <br />
        {COMPANY.address.formatted}
      </p>
    </LegalPage>
  )
}
