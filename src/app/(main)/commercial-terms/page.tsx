import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'
import { API_AVAILABLE } from '@/lib/pricing'

/**
 * The agreement for an organisation, as opposed to a person.
 *
 * The pair to /consumer-terms: same base document at /terms, split by
 * audience. This half carries what a church board, a practice manager or a
 * procurement reviewer has to see before they can sign anything -- order
 * forms, invoicing, confidentiality, a data processing agreement, an
 * indemnity, a liability cap tied to fees -- none of which belongs in front of
 * a member paying monthly.
 *
 * Two constraints this page is written under:
 *
 * - It must not sell what does not exist. API_AVAILABLE is read rather than
 *   described, so this page cannot grant API access or a private deployment
 *   while neither is built. The same rule the /license page is written under,
 *   for the same reason: a commercial agreement that grants a right we cannot
 *   deliver is a commitment, not a marketing page.
 * - It must not quietly buy the customer access to its people's
 *   conversations. A church paying for two hundred seats is paying for care,
 *   not for a window into it, and section 6 says so in the contract rather
 *   than leaving it to the product to enforce.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/commercial-terms') },
  title: 'Terms of Service: Commercial · MyVow',
  description:
    'The agreement for an organisation buying MyVow: seats and plans, customer content and training, data protection, confidentiality, fees and invoicing, term and termination, indemnities and liability.',
}

export default function CommercialTermsPage() {
  return (
    <LegalPage
      selfHref="/commercial-terms"
      title="Terms of Service: Commercial"
      subtitle="For an organisation buying MyVow for the people it serves or employs — a church, ministry, practice, employer or charity. It sits on top of the Terms & Conditions and replaces the parts written for an individual consumer."
    >
      <h2 id="which">A. Who these terms are for</h2>
      <p>
        These terms govern where an organisation (&ldquo;Customer&rdquo;) is the paying party: a
        church or ministry plan, a team or enterprise plan, seats bought for a counselling or
        coaching practice, or any order placed by an entity rather than by a person for themselves.
      </p>
      <p>
        An individual paying for their own account is covered by the{' '}
        <Link href="/consumer-terms">Consumer Terms</Link> instead. A US school or district is
        covered by the <Link href="/k12-terms">US K-12 Terms</Link> and the{' '}
        <Link href="/k12-dpa">US K-12 Data Processing Agreement</Link>.
      </p>
      <p>
        The agreement is these terms, the <Link href="/terms">Terms &amp; Conditions</Link>, the{' '}
        <Link href="/usage-policy">Usage Policy</Link>, the <Link href="/license">License</Link>,
        the <Link href="/privacy">Privacy Policy</Link>, any data processing agreement or business
        associate agreement we sign, and each order we accept. <strong>Where they conflict, the
        order governs first, then these terms, then the rest.</strong> The consumer-specific
        provisions of the Terms &amp; Conditions and the Consumer Terms do not apply to a Customer.
      </p>
      <p>
        If Customer has a separate signed agreement with us covering the same subject matter, that
        agreement governs and this page does not.
      </p>

      <h2 id="services">B. Services, seats and users</h2>
      <p>
        We grant Customer a non-exclusive, non-transferable, revocable right to access the service
        for the number of seats and the term stated in its order, for its own internal purposes and
        for the people it serves. The licence grant and its limits are on the{' '}
        <Link href="/license">License</Link> page and are part of these terms.
      </p>
      <ul>
        <li>
          <strong>A seat is one named person.</strong> Seats may be reassigned when someone leaves;
          they may not be shared, pooled between people, or used concurrently by two users.
        </li>
        <li>
          <strong>Users hold their own accounts</strong> and accept the Terms &amp; Conditions and
          the Usage Policy themselves. Customer is responsible for ensuring the people it
          provisions are eligible — 18 or over — and are told what the product is before they use
          it.
        </li>
        <li>
          <strong>Administrators.</strong> Customer names the administrators who can manage seats,
          and is responsible for keeping that list current and for everything done under its
          administrative credentials.
        </li>
        <li>
          <strong>{API_AVAILABLE ? 'API access' : 'No API, and no private deployment.'}</strong>{' '}
          {API_AVAILABLE
            ? 'API access is governed by the order and by the License.'
            : 'Neither is offered today, and these terms grant neither. Nothing in this agreement is a licence to model weights, to a self-hosted copy, or to programmatic access, and any future availability will be priced and contracted separately.'}
        </li>
      </ul>

      <h2 id="content">C. Customer content and training</h2>
      <p>
        <strong>Customer content stays Customer&apos;s.</strong> As between the parties, Customer
        and its users own what they put in and what the model writes back to them. We receive only
        the permission needed to operate the service: to host it, process it, display it to the
        person it belongs to, and transmit it to the model provider that generates a response.
      </p>
      <p>
        <strong>Training.</strong> We improve our own model from conversation data only on the basis
        of an individual user&apos;s own consent, and only after identifying details are stripped.
        On Customer&apos;s written instruction we will exclude Customer&apos;s seats from that
        entirely. Third-party model providers used for inference are contractually prohibited from
        training their general-purpose models on the content we send them. Section 5 of the{' '}
        <Link href="/privacy">Privacy Policy</Link> is the detail.
      </p>
      <p>
        <strong>Safety review operates regardless.</strong> Messages that trigger a crisis
        classification or an escalation are reviewed by people. That is the product working as
        described and is not something either party can switch off by agreement.
      </p>

      <h2 id="privacy">D. Data protection</h2>
      <p>
        Where we process personal data on Customer&apos;s behalf, Customer is the controller and we
        are the processor. We will enter a data processing agreement on request, covering purpose
        limitation, confidentiality of personnel, sub-processors with 30 days&apos; notice and a
        right to object, assistance with individual rights requests, security measures, breach
        notification, and return or deletion on termination. Signed, it forms part of this
        agreement and governs over it on the subject of personal data.
      </p>
      <p>
        Where Customer is a HIPAA covered entity and we handle protected health information for it,
        a business associate agreement is required before that processing begins, and the{' '}
        <Link href="/npp">Notice of Privacy Practices</Link> describes the clinical lane it covers.
      </p>

      <h2 id="trust">E. Trust, safety and restrictions</h2>
      <p>
        The <Link href="/usage-policy">Usage Policy</Link> applies to Customer and to every person
        it provisions, and a breach by a user is a breach by Customer. Section 4 of that policy sets
        out the obligations that are specific to organisations: tell your users what this is, do not
        read their conversations, have somewhere to escalate to, and keep access current.
      </p>
      <p>
        <strong>Customer evaluates the outputs.</strong> Customer is responsible for deciding
        whether the service fits its use case, for telling its users to verify factual claims, and
        for ensuring the conditions on high-risk uses in section 3 of the Usage Policy are met — a
        qualified person reviews and is accountable for any decision about safety, children,
        clinical care, legal steps, church discipline or employment.
      </p>
      <p>
        <strong>Customer does not acquire access to its people&apos;s conversations.</strong>{' '}
        Paying for a seat does not entitle Customer, its officers or its staff to read a user&apos;s
        conversations, journal or case file. Escalated cases reach Customer&apos;s care team as a
        pseudonymous brief; revealing an identity is a separate, rate-limited action that is
        recorded. Customer agrees not to require a user to surrender their own transcript as a
        condition of pastoral care, employment or membership.
      </p>

      <h2 id="confidentiality">F. Confidentiality</h2>
      <p>
        Each party may receive non-public information from the other that is marked confidential or
        that a reasonable person would understand to be confidential. Each will use it only for this
        agreement, protect it with at least reasonable care, and disclose it only to personnel and
        advisers who need it and are bound to equivalent terms. Customer content is Customer&apos;s
        confidential information.
      </p>
      <p>
        The obligation does not apply to information that is public through no fault of the
        recipient, was already known free of obligation, is independently developed, or is lawfully
        received from a third party. Disclosure compelled by law is permitted, with notice to the
        other party where that is lawful. On request at the end of the term, each party will delete
        or return the other&apos;s confidential information, except for copies retained in routine
        backups or required by law.
      </p>

      <h2 id="ip">G. Intellectual property</h2>
      <p>
        Neither party gains rights in the other&apos;s intellectual property except as expressly
        granted here. We retain everything in the service, the model and our published material;
        Customer retains everything in its own content and marks. No implied licence arises from
        this agreement or from performance under it.
      </p>

      <h2 id="publicity">H. Publicity</h2>
      <p>
        We may identify Customer as a customer by name and logo on our website and in materials
        describing the service. Customer may opt out at any time by writing to{' '}
        <strong>{COMPANY.supportEmail}</strong>, and we will stop within 30 days. Any case study,
        quotation or joint announcement requires Customer&apos;s prior written approval.
      </p>

      <h2 id="fees">I. Fees, invoicing and taxes</h2>
      <ul>
        <li>
          <strong>Fees are those in the order.</strong> Unless the order says otherwise, fees are
          payable in advance for the term, invoices are due 30 days from the invoice date, and
          amounts are non-refundable except where these terms, the{' '}
          <Link href="/refund">Refund Policy</Link> or the law provide otherwise.
        </li>
        <li>
          <strong>Seat increases</strong> may be ordered mid-term and are charged pro rata to the
          end of the current term. Reductions take effect at renewal.
        </li>
        <li>
          <strong>Taxes.</strong> Fees are exclusive of sales tax, VAT and similar taxes, which
          Customer pays. Each party is responsible for its own income taxes. Where withholding is
          required by law, Customer will gross up so that we receive the amount we would have
          received without it.
        </li>
        <li>
          <strong>Late or unpaid invoices.</strong> We will give notice and a reasonable
          opportunity to pay before suspending. Suspension for non-payment does not relieve
          Customer of fees for the term.
        </li>
        <li>
          <strong>Price changes</strong> take effect at renewal and are notified at least 30 days
          before the renewal date.
        </li>
      </ul>

      <h2 id="term">J. Term, termination and suspension</h2>
      <ul>
        <li>
          <strong>Term.</strong> As stated in the order, renewing for successive periods of the
          same length unless either party gives notice at least 30 days before the renewal date.
        </li>
        <li>
          <strong>Termination for cause.</strong> Either party may terminate for a material breach
          the other has not cured within 30 days of written notice, or immediately on the other&apos;s
          insolvency.
        </li>
        <li>
          <strong>Suspension.</strong> We may suspend access, in whole or in part, for non-payment
          after notice, for a breach of the <Link href="/usage-policy">Usage Policy</Link>, or
          immediately where continued access presents a risk to a person or to the security of the
          service. We will restore access as soon as the cause is resolved.
        </li>
        <li>
          <strong>Effect.</strong> Access ends, unpaid fees for the term fall due, and each party
          returns or deletes the other&apos;s confidential information. Where we terminate without
          cause or Customer terminates for our uncured breach, we refund fees prepaid for the
          unused part of the term. Users may export or delete their own data from their settings
          pages; Customer cannot export a user&apos;s personal content on their behalf.
        </li>
        <li>
          <strong>Survival.</strong> Sections C, F, G, I, K, L and M survive, along with any term
          which by its nature should.
        </li>
      </ul>

      <h2 id="indemnity">K. Indemnities</h2>
      <p>
        <strong>By us.</strong> We will defend Customer against a third-party claim that the
        service, used as permitted, infringes that party&apos;s intellectual property rights, and
        pay damages finally awarded or agreed in settlement. If such a claim is made we may modify
        the service, obtain a licence, or terminate the affected part and refund the unused fees.
        This does not apply to claims arising from Customer content, from use outside this
        agreement, or from combination with anything we did not supply.
      </p>
      <p>
        <strong>By Customer.</strong> Customer will defend us against third-party claims arising
        from Customer content, from Customer&apos;s or its users&apos; breach of the{' '}
        <Link href="/usage-policy">Usage Policy</Link>, or from a decision Customer took on the
        basis of an output without the human review section 3 of that policy requires.
      </p>
      <p>
        Each indemnity is conditional on prompt notice, control of the defence by the indemnifying
        party, and reasonable cooperation. No settlement that admits liability or imposes an
        obligation on the other party may be made without its consent.
      </p>

      <h2 id="warranties">L. Warranties and liability</h2>
      <p>
        Each party warrants that it has authority to enter this agreement. We warrant that we will
        provide the service with reasonable care and skill. <strong>Otherwise the service is
        provided as is.</strong> We do not warrant that outputs are accurate, complete or suitable
        for a particular purpose; it is a pre-launch product and we would rather say so than imply
        a guarantee we cannot hold.
      </p>
      <p>
        Neither party is liable for indirect, incidental, special or consequential loss, or for lost
        profits, revenue or anticipated savings. Each party&apos;s total liability arising out of
        this agreement is limited to the fees paid or payable by Customer in the 12 months before
        the event giving rise to the claim.
      </p>
      <p>
        These limits do not apply to Customer&apos;s payment obligations, to either party&apos;s
        indemnity obligations, to a breach of confidentiality, or to liability that cannot lawfully
        be excluded — including death or personal injury caused by negligence, and fraud.
      </p>

      <h2 id="general">M. General</h2>
      <ul>
        <li>
          <strong>Notices</strong> to us go to <strong>{COMPANY.supportEmail}</strong> and to the
          registered address below; notices to Customer go to the contacts on its order.
        </li>
        <li>
          <strong>Amendments</strong> to these terms are notified at least 30 days before renewal
          and take effect at renewal. An order is amended only in writing signed by both parties.
        </li>
        <li>
          <strong>Assignment.</strong> Neither party may assign without the other&apos;s consent,
          except to a successor of its business, on notice.
        </li>
        <li>
          <strong>Independent contractors.</strong> Nothing here creates a partnership, joint
          venture, agency or employment relationship.
        </li>
        <li>
          <strong>Export and sanctions.</strong> Each party will comply with applicable export
          control and sanctions laws.
        </li>
        <li>
          <strong>Force majeure.</strong> Neither party is liable for a failure caused by an event
          beyond its reasonable control, other than a failure to pay. If it continues for a
          prolonged period, either party may terminate and we refund the unused fees.
        </li>
        <li>
          <strong>Severability and waiver.</strong> If a provision is unenforceable the rest stands.
          A failure to enforce is not a waiver.
        </li>
        <li>
          <strong>Governing law.</strong> The laws of <strong>{LEGAL.jurisdiction}</strong>, whose
          courts have exclusive jurisdiction. Before formal proceedings, please write to{' '}
          <strong>{COMPANY.supportEmail}</strong>: most disputes end there.
        </li>
        <li>
          <strong>Entire agreement.</strong> These documents are the whole agreement on their
          subject and replace prior discussions. Terms on a purchase order or vendor portal do not
          apply unless we sign them.
        </li>
      </ul>

      <h2 id="contact">N. Contact</h2>
      <p>
        Orders, seats and invoicing: <strong>{COMPANY.supportEmail}</strong>
        <br />
        Data protection agreements and privacy: <strong>{COMPANY.privacyEmail}</strong>
      </p>
      <p>
        {COMPANY.legalName}
        <br />
        {COMPANY.address.line1}, {COMPANY.address.line2}
        <br />
        {COMPANY.address.city}, {COMPANY.address.region} {COMPANY.address.postalCode},{' '}
        {COMPANY.address.country}
        <br />
        {COMPANY.phone.display}
      </p>
    </LegalPage>
  )
}
