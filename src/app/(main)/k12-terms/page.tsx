import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'
import {
  K12_STUDENT_SERVICE_AVAILABLE,
  K12_STUDENT_SERVICE_STATUS,
} from '@/lib/k12-student-service'

/**
 * The agreement for a US school or district, written for a product that is
 * mid-way to serving them.
 *
 * Two true things have to sit on one page. A model built for K-12 students is
 * planned, and is the reason this paperwork exists at all. And the service a
 * district can license *today* is the adult one: accounts are 18+, the
 * assistant talks about infidelity, separation, finances and safety, and its
 * safety thresholds were tuned for a spouse in crisis rather than a
 * fourteen-year-old.
 *
 * Writing only the first would license a product that does not exist. Writing
 * only the second would be a flat "no students, ever" in a contract the
 * company intends to outgrow. So the page does both: section A.1 licenses the
 * staff-facing use available now, A.2 describes the student-facing service and
 * the five things that must be true before a student uses it, and the grant
 * itself is gated on K12_STUDENT_SERVICE_AVAILABLE -- the same device as
 * API_AVAILABLE on /commercial-terms. One flag, four documents, and no prose
 * to hunt down on the day it ships.
 *
 * The FERPA designation in section C stands either way. It is written for the
 * realistic case rather than the roadmap one: an education record reaching us
 * through a sentence a staff member typed, which is what a district's counsel
 * asks about first.
 *
 * Section M says where we actually are on accessibility rather than implying
 * an audit we have not had. Early-stage and on the roadmap is a fair answer to
 * a procurement questionnaire; a VPAT that does not exist is not.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/k12-terms') },
  title: 'Terms of Service: US K-12 · MyVow',
  description:
    'The agreement for a US school, district or state educational agency licensing MyVow: what staff can use today, the student-facing service in development and what must be in place before a student uses it, FERPA and student-privacy handling, public-sector terms, fees, termination and liability.',
}

export default function K12TermsPage() {
  return (
    <LegalPage
      selfHref="/k12-terms"
      title="Terms of Service: US K-12"
      subtitle={
        K12_STUDENT_SERVICE_AVAILABLE
          ? 'For a US school, district, charter school or state educational agency, covering both staff use and the student-facing service.'
          : 'For a US school, district, charter school or state educational agency. What you can license today is the adult service, for staff. A model built for K-12 students is in development, and section A.2 sets out what has to be in place before a student uses it.'
      }
    >
      <h2 id="scope">A. Who this is for, and what it covers</h2>
      <p>
        These terms apply where a US K-12 school, school district, charter school, diocese or
        private school, or a state educational agency (&ldquo;Customer&rdquo;) licenses{' '}
        {LEGAL.product} — or where an employee signs up on the institution&apos;s behalf. They are
        not consumer terms: an individual paying for their own account is covered by the{' '}
        <Link href="/consumer-terms">Consumer Terms</Link>, and a non-education organisation by the{' '}
        <Link href="/commercial-terms">Commercial Terms</Link>.
      </p>
      <p>
        The agreement is these terms, the <Link href="/k12-dpa">US K-12 Data Processing
        Agreement</Link>, the <Link href="/usage-policy">Usage Policy</Link>, the{' '}
        <Link href="/license">License</Link>, the <Link href="/privacy">Privacy Policy</Link>, the{' '}
        <Link href="/terms">Terms &amp; Conditions</Link> for anything not addressed here, and each
        order we accept. <strong>Where they conflict: the order first, then the K-12 Data
        Processing Agreement on anything concerning personal data, then these terms, then the
        rest.</strong> A separate signed agreement with Customer governs over all of it.
      </p>

      <h3>A.1 What is licensed today: staff use</h3>
      <p>
        The service Customer can license under these terms is the adult service, for adults. That
        is a statement about what exists right now, not a judgement about whether students should
        ever be served &mdash; see A.2. While it holds, it is a term of the agreement:
      </p>
      <ul>
        <li>
          <strong>Users must be adults aged 18 or over</strong> who are employees, contractors or
          authorised volunteers of Customer.
        </li>
        <li>
          <strong>Customer will not create, request or permit an account for a student</strong>, and
          will not give a student access to an account it holds, until the student-facing service is
          available and the conditions in A.2 are met.
        </li>
        <li>
          <strong>The service will not be used to counsel, assess, discipline or evaluate a
          student</strong>, or as any part of instruction, a classroom activity or a student
          support plan.
        </li>
        <li>
          <strong>Permitted use is staff-facing:</strong> professional development and training for
          counselling, chaplaincy and family-engagement staff; support for the marriages of
          Customer&apos;s own employees where Customer offers it as a benefit; and work with
          parents and guardians who are themselves adult users of the service.
        </li>
      </ul>
      <p>
        We may end access to any account we reasonably believe belongs to a minor, and we will tell
        Customer when we do. This is not a policy against serving young people; it is what we owe
        them while the only thing we have to offer is a model built for their parents.
      </p>

      <h3>A.2 The student-facing service</h3>
      <p>
        <strong>
          A model built for K-12 students is {K12_STUDENT_SERVICE_AVAILABLE ? 'available' : K12_STUDENT_SERVICE_STATUS}.
        </strong>{' '}
        It is the reason these terms exist rather than a note at the end of the{' '}
        <Link href="/commercial-terms">Commercial Terms</Link>, and a district reading this page
        before a budget cycle should know it is coming. What it is not is something this agreement
        licenses today.
      </p>
      <p>
        Before any student uses a MyVow service, all of the following will be in place. We are
        writing them down now, while they are still commitments we can be held to rather than
        decisions taken under launch pressure:
      </p>
      <ol>
        <li>
          <strong>A model evaluated for that audience.</strong> Not the adult model with a lower
          reading age: one whose behaviour has been assessed for students, and whose evaluation we
          report the way the{' '}
          <Link href="/responsible-ai">Responsible AI Policy</Link> requires.
        </li>
        <li>
          <strong>A safety layer with age-appropriate thresholds</strong>, and an escalation route
          that reaches the school&apos;s own safeguarding lead &mdash; not a marriage counsellor, and
          not a queue designed for couples.
        </li>
        <li>
          <strong>A signed student-data rider</strong> with Customer, carrying the state-law terms
          in section C.3 and amending Schedule 1 of the{' '}
          <Link href="/k12-dpa">Data Processing Agreement</Link> to describe the processing
          accurately before it begins.
        </li>
        <li>
          <strong>Consent handled properly.</strong> Verifiable parental consent where COPPA or
          state law requires it, and a notice written for a parent rather than for a lawyer.
        </li>
        <li>
          <strong>Separate accounts.</strong> A student account will be its own thing, with its own
          defaults, not an adult account with a different date of birth on it.
        </li>
      </ol>
      {K12_STUDENT_SERVICE_AVAILABLE ? (
        <p>
          The student-facing service is covered by these terms as amended by Customer&apos;s
          student-data rider. Where the rider and these terms differ on student data, the rider
          governs.
        </p>
      ) : (
        <p>
          <strong>Until then, nothing in this agreement licenses student use</strong>, and no
          statement on our website, in a proposal or in a conversation with us grants it either.
          When it is available we will publish the terms that cover it, and a Customer already on
          these terms will be offered the rider rather than having it applied silently. If
          Customer is planning a programme around it, write to{' '}
          <strong>{COMPANY.supportEmail}</strong> and we will tell you honestly where it is.
        </p>
      )}

      <h2 id="content">B. Customer content and training</h2>
      <p>
        Customer and its users keep their inputs and own the outputs they receive. We receive only
        the permission needed to operate the service — hosting, processing, displaying it back to
        the user, and transmitting it to the model provider that generates the response.
      </p>
      <p>
        <strong>We do not train our models on content from a K-12 licence.</strong> The
        consent-based model-improvement programme described in section 5 of the{' '}
        <Link href="/privacy">Privacy Policy</Link> does not apply to Customer&apos;s seats, and
        they are excluded from it whether or not an individual user has ticked anything. Third-party
        model providers used for inference are contractually prohibited from training their
        general-purpose models on content we send them.
      </p>

      <h2 id="privacy">C. Data privacy, FERPA and student data</h2>
      <p>
        Processing of personal data under this agreement is governed by the{' '}
        <Link href="/k12-dpa">US K-12 Data Processing Agreement</Link>, which is incorporated here
        by reference. Customer is the controller; we are the processor and act only on
        Customer&apos;s documented instructions.
      </p>
      <p>
        <strong>Under the service as licensed today, no student data is expected.</strong> There are
        no student accounts (section A.1), so we do not collect anything directly from students and
        do not knowingly collect information from or about a student. When the student-facing
        service in A.2 is available, the processing it involves is described in an amended Schedule
        1 of the <Link href="/k12-dpa">Data Processing Agreement</Link> and governed by
        Customer&apos;s student-data rider, signed before any student uses it.
      </p>
      <p>
        <strong>Where student data reaches us anyway</strong> — because a staff member described a
        family in a conversation, for example — and it constitutes an education record under FERPA
        (20 U.S.C. § 1232g; 34 CFR Part 99):
      </p>
      <ul>
        <li>
          We act as a <strong>School Official</strong> with a legitimate educational interest,
          under Customer&apos;s direct control for the purposes of that designation.
        </li>
        <li>
          Customer represents that it has authority to make that designation, that its annual
          notification of FERPA rights permits it, and that it will not knowingly direct student
          data to the service outside it.
        </li>
        <li>
          We will not redisclose it except as Customer directs or the law requires, and we will not
          use it for any purpose other than the one Customer gave it to us for.
        </li>
        <li>
          <strong>We never sell student data, use it for targeted advertising, or profile a
          student.</strong> We do not do these things with anyone&apos;s data, and here it is also
          a term of the contract.
        </li>
      </ul>
      <p>
        <strong>COPPA.</strong> The service is not directed to children and we do not knowingly
        collect personal information from a child under 13. If we learn that we have, we delete it
        and notify Customer.
      </p>
      <h3>C.3 State student-privacy law</h3>
      <p>
        Several states require specific contractual provisions — California&apos;s SOPIPA and AB 1584, New York Education Law § 2-d and its
        parents&apos; bill of rights, Illinois SOPPA, and others. Tell us before signing which
        apply to Customer and we will address them in a rider; we would rather negotiate a rider
        than claim a compliance posture we have not checked against Customer&apos;s state.
      </p>

      <h2 id="trust">D. Trust, safety and restrictions</h2>
      <p>
        The <Link href="/usage-policy">Usage Policy</Link> applies to Customer and to every user it
        provisions, and a breach by a user is a breach by Customer. In addition:
      </p>
      <ul>
        <li>
          <strong>Customer evaluates the outputs.</strong> Customer decides whether the service fits
          its purpose and will instruct its users to verify factual claims before relying on them.
        </li>
        <li>
          <strong>A qualified person decides.</strong> No output may be the basis of a decision
          about a student, a family, a safeguarding referral, a staff member&apos;s employment or
          anyone&apos;s clinical care without review by a qualified person who is accountable for
          the decision. Section 3 of the Usage Policy sets the condition out in full.
        </li>
        <li>
          <strong>Mandatory reporting stays with Customer.</strong> The service does not discharge
          any mandated-reporter duty, Title IX obligation, or child protection procedure, and must
          not be used as a step in one.
        </li>
        <li>
          <strong>Not a crisis service.</strong> It must not be offered as a crisis line, an
          out-of-hours duty service, or the only route by which a person can reach help.
        </li>
        <li>
          <strong>Account security.</strong> Customer is responsible for activity under its
          accounts and administrative credentials, and will tell us promptly of any suspected
          compromise.
        </li>
      </ul>

      <h2 id="confidentiality">E. Confidentiality</h2>
      <p>
        Each party will use the other&apos;s non-public information only for this agreement,
        protect it with at least reasonable care, and disclose it only to people who need it and
        are bound to equivalent terms. Customer content is Customer&apos;s confidential
        information. The usual exclusions apply — information that is public, already known,
        independently developed, or lawfully received from a third party — and disclosure compelled
        by law is permitted, with notice where lawful. Section N addresses public records law,
        which overrides this section where it applies.
      </p>

      <h2 id="ip">F. Intellectual property, and G. Publicity</h2>
      <p>
        Neither party gains rights in the other&apos;s intellectual property except as expressly
        granted. We will <strong>not</strong> name Customer, use its marks, or publish a case study
        about it without Customer&apos;s prior written consent — the opt-out default in the
        Commercial Terms is reversed here, because a public body&apos;s name on a vendor&apos;s
        website is not ours to take.
      </p>

      <h2 id="fees">H. Fees</h2>
      <ul>
        <li>Fees, seat counts and the term are those in Customer&apos;s order. We accept purchase orders.</li>
        <li>Invoices are due 30 days from the invoice date unless the order or applicable law says otherwise.</li>
        <li>
          Public entities are generally exempt from sales tax on production of an exemption
          certificate; otherwise fees are exclusive of applicable taxes.
        </li>
        <li>
          <strong>No automatic renewal into an unfunded year.</strong> A K-12 term does not
          auto-renew unless Customer&apos;s order says it does. We will invite renewal in writing
          at least 30 days before the term ends.
        </li>
        <li>
          <strong>Non-appropriation.</strong> If funds are not appropriated for a subsequent
          period, Customer may terminate at the end of the funded period on written notice, without
          penalty.
        </li>
        <li>We will give notice and a reasonable chance to pay before suspending for non-payment.</li>
      </ul>

      <h2 id="term">I. Term, termination and suspension</h2>
      <ul>
        <li>The term is stated in the order.</li>
        <li>
          Either party may terminate for a material breach uncured 30 days after written notice.
        </li>
        <li>
          <strong>Termination for convenience.</strong> Where Customer has a statutory right to
          terminate for convenience, it may exercise it on 30 days&apos; written notice; we will
          refund fees prepaid for the unused part of the term.
        </li>
        <li>
          We may suspend access for a breach of the <Link href="/usage-policy">Usage Policy</Link>,
          for non-payment after notice, or immediately where continued access presents a risk to a
          person or to the security of the service.
        </li>
        <li>
          On termination, personal data is returned or deleted as the{' '}
          <Link href="/k12-dpa">Data Processing Agreement</Link> requires. Sections B, C, E, F, H,
          K, L and this sentence survive.
        </li>
      </ul>

      <h2 id="disputes">J. Disputes and governing law</h2>
      <p>
        Please write to <strong>{COMPANY.supportEmail}</strong> first; most disputes end there.
      </p>
      <p>
        <strong>There is no arbitration clause, no jury waiver and no class-action waiver in this
        agreement.</strong> We are not asking a public body to give up a forum it may not lawfully
        give up, and we are not asking a private school to either.
      </p>
      <p>
        These terms are governed by the laws of <strong>{LEGAL.jurisdiction}</strong> — except that
        where Customer is a public entity whose law requires that its own state&apos;s law govern
        and that venue lie in its own state, that requirement controls and this sentence yields to
        it.
      </p>

      <h2 id="indemnity">K. Indemnities</h2>
      <p>
        <strong>By us.</strong> We will defend Customer against a third-party claim that the
        service, used as permitted, infringes intellectual property rights, and pay damages finally
        awarded or agreed.
      </p>
      <p>
        <strong>By Customer.</strong> Customer will defend us against third-party claims arising
        from its content, from a breach of section A.1 (student use), from a breach of the{' '}
        <Link href="/usage-policy">Usage Policy</Link> by Customer or its users, or from a decision
        taken on an output without the human review section D requires —{' '}
        <strong>except where Customer is a public entity prohibited by law from giving an
        indemnity</strong>, in which case this paragraph does not apply and each party bears its
        own liability under applicable law. Where the law of Customer&apos;s state gives its
        Attorney General control of the defence, that control applies.
      </p>

      <h2 id="warranties">L. Warranties and liability</h2>
      <p>
        Each party warrants that it has authority to enter this agreement; Customer additionally
        warrants that the signatory may bind the institution. We warrant that we will provide the
        service with reasonable care and skill. Otherwise the service is provided as is, and{' '}
        <strong>outputs may be wrong</strong>: we do not warrant their accuracy, completeness or
        fitness for a purpose.
      </p>
      <p>
        Neither party is liable for indirect or consequential loss, or for lost profits or savings.
        Each party&apos;s total liability is limited to the fees paid or payable by Customer in the
        12 months before the event giving rise to the claim. These limits do not apply to payment
        obligations, to the indemnities in section K, to a breach of confidentiality, or to
        liability that cannot lawfully be excluded.
      </p>

      <h2 id="accessibility">M. Accessibility</h2>
      <p>
        We build to WCAG 2.1 Level AA as our working standard. On the question procurement
        questionnaires usually assume an answer to: <strong>an independent accessibility audit and a
        published VPAT are on our roadmap and are not done yet.</strong> We are early, and we would
        rather a district heard that from us than discovered it after signing.
      </p>
      <p>
        In the meantime: we will share our current accessibility status honestly on request, tell
        Customer where a specific requirement stands before it signs, and treat an accessibility
        defect Customer reports as a defect to fix rather than a feature request. If Customer&apos;s
        procurement rules require a completed VPAT today, tell us before signing.
      </p>

      <h2 id="public-records">N. Public records</h2>
      <p>
        Where Customer is subject to a public records or freedom of information law, it may disclose
        this agreement and its order as that law requires. Where the law allows, please give us
        prior notice so we can seek protection for anything genuinely confidential; a disclosure
        Customer is legally obliged to make is not a breach of section E.
      </p>

      <h2 id="general">O. General</h2>
      <ul>
        <li>
          <strong>Notices</strong> to us: <strong>{COMPANY.supportEmail}</strong> and the registered
          address below. To Customer: the contacts on its order.
        </li>
        <li>
          <strong>Amendments.</strong> We may make non-material changes to these terms on notice.
          Material changes take effect at renewal, or earlier by written agreement.
        </li>
        <li>
          <strong>Assignment</strong> requires the other party&apos;s consent, except to a successor
          of the business on notice.
        </li>
        <li>
          <strong>Export, anti-corruption and sanctions</strong> laws apply to both parties.
        </li>
        <li>
          <strong>Force majeure, severability and waiver</strong> are as in section M of the{' '}
          <Link href="/commercial-terms">Commercial Terms</Link>.
        </li>
        <li>
          <strong>Entire agreement.</strong> These documents are the whole agreement on their
          subject. Terms printed on a purchase order do not apply unless we sign them.
        </li>
      </ul>

      <h2 id="contact">P. Contact</h2>
      <p>
        Licensing, orders and purchase orders: <strong>{COMPANY.supportEmail}</strong>
        <br />
        Data protection, FERPA questions and riders: <strong>{COMPANY.privacyEmail}</strong>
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
