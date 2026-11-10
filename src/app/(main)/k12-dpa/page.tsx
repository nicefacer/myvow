import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'
import {
  K12_STUDENT_SERVICE_AVAILABLE,
  K12_STUDENT_SERVICE_STATUS,
} from '@/lib/k12-student-service'
import { TableScroll } from '@/components/ui/table-scroll'

/**
 * The processor-side half of a school licence.
 *
 * Published rather than sent on request because a district's counsel reads
 * the DPA before the terms, and "available on request" is how a procurement
 * cycle stalls for a month.
 *
 * Its shape is unusual for a K-12 DPA, and deliberately so. A student-facing
 * model is planned, but there are no student accounts yet (section A.1 of
 * /k12-terms), so the honest schedule of processing today is staff personal
 * data plus whatever a staff member typed about a family. Schedule 1 says
 * that, and says what gets added by amendment when the student service ships,
 * rather than describing a student data pipeline we do not operate yet.
 * Section 4 still makes the FERPA and student-privacy commitments in full,
 * because the realistic failure mode is not a roster import -- it is one
 * sentence in one conversation, and the commitments have to cover it today.
 *
 * Schedule 2 lists the controls that exist in this repository, then says where
 * the certifications are: SOC 2 and ISO 27001 are roadmap items for an early
 * company, not things we hold. A procurement reviewer gets a straight answer
 * and a direction of travel, which is what we can honestly offer; what we
 * cannot offer is a report number.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/k12-dpa') },
  title: 'Data Processing Agreement: US K-12 · MyVow',
  description:
    'The data processing agreement for a US school or district licensing MyVow: roles, instructions, FERPA and student-privacy commitments, sub-processors, individual requests, security measures, breach notification and deletion.',
}

export default function K12DpaPage() {
  return (
    <LegalPage
      selfHref="/k12-dpa"
      title="Data Processing Agreement: US K-12"
      subtitle="How we handle personal data for a school or district customer. Customer is the controller and we are the processor. While the student-facing service is still in development, this document covers the staff data we actually hold \u2014 and says what is added to it before a student ever uses the service."
    >
      <h2 id="scope">1. Scope</h2>
      <p>
        This agreement (&ldquo;DPA&rdquo;) forms part of the{' '}
        <Link href="/k12-terms">US K-12 Terms of Service</Link> between {COMPANY.legalName}{' '}
        (&ldquo;we&rdquo;, the processor) and the school, district, charter school or state
        educational agency named in the order (&ldquo;Customer&rdquo;, the controller). It applies
        to personal data we process on Customer&apos;s behalf in providing the service.
      </p>
      <p>
        <strong>Where this DPA conflicts with any other document in the agreement on the subject
        of personal data, this DPA governs.</strong> Where a state student-privacy law requires
        particular terms, those are added in a rider and the rider governs over this page.
      </p>

      <h2 id="definitions">2. Definitions</h2>
      <ul>
        <li>
          <strong>Customer Personal Data</strong> — personal data we process on Customer&apos;s
          behalf under the agreement.
        </li>
        <li>
          <strong>Student Data</strong> — personal data relating to a student, including anything
          that is an education record under FERPA. The service as licensed today is not expected to
          generate any, because there are no student accounts; section 4 governs what happens if it
          does anyway, and what changes when the student-facing service arrives.
        </li>
        <li>
          <strong>User</strong> — an adult employee, contractor or authorised volunteer of
          Customer with an account.
        </li>
        <li>
          <strong>Sub-processor</strong> — a third party we engage to process Customer Personal
          Data.
        </li>
        <li>
          <strong>Security Breach</strong> — a breach of security leading to accidental or unlawful
          destruction, loss, alteration, unauthorised disclosure of, or access to, Customer
          Personal Data.
        </li>
        <li>
          <strong>De-identified Data</strong> — data from which direct and indirect identifiers
          have been removed such that a person cannot reasonably be re-identified, and which we do
          not attempt to re-identify.
        </li>
      </ul>

      <h2 id="roles">3. Roles and instructions</h2>
      <ul>
        <li>
          <strong>Customer is the controller</strong> and determines the purposes and means of
          processing. We are the processor and process only on Customer&apos;s documented
          instructions, which are: the agreement, this DPA, the order, and the configuration
          Customer chooses in the product.
        </li>
        <li>
          <strong>We will not sell Customer Personal Data</strong>, share it for cross-context
          behavioural advertising, use it for targeted advertising, or build a profile of any
          individual for a purpose other than providing the service.
        </li>
        <li>
          <strong>We will not train our models on Customer Personal Data.</strong> Customer&apos;s
          seats are excluded from the consent-based model-improvement programme described in the{' '}
          <Link href="/privacy">Privacy Policy</Link>, regardless of what an individual user has
          consented to.
        </li>
        <li>
          <strong>We will tell Customer</strong> if we believe an instruction infringes applicable
          data protection law, and we may pause the processing concerned while that is resolved.
        </li>
        <li>
          <strong>Confidentiality of personnel.</strong> Everyone we allow to process Customer
          Personal Data is bound by confidentiality obligations and sees it only where their role
          requires it.
        </li>
        <li>
          <strong>Safety review.</strong> Messages that trigger a crisis classification or an
          escalation are reviewed by our safety personnel. This is part of the service Customer is
          instructing us to provide, and it cannot be disabled.
        </li>
        <li>
          <strong>De-identified data.</strong> We may create and use de-identified and aggregated
          data for operating, securing and improving the service. It is not Customer Personal Data
          and we will not re-identify it.
        </li>
      </ul>

      <h2 id="student-data">4. Student data, FERPA and state law</h2>
      <p>
        <strong>We do not collect anything directly from students today</strong>, and the agreement
        does not yet permit student accounts. Customer undertakes not to direct Student Data to the
        service while that is so.
      </p>
      <p>
        <strong>
          The student-facing K-12 service is{' '}
          {K12_STUDENT_SERVICE_AVAILABLE ? 'available' : K12_STUDENT_SERVICE_STATUS}.
        </strong>{' '}
        {K12_STUDENT_SERVICE_AVAILABLE
          ? 'Its processing is described in Schedule 1 as amended by Customer\u2019s signed student-data rider, which governs over this page on student data.'
          : 'When it arrives, Student Data becomes processing this DPA has to describe rather than merely contain: Schedule 1 is amended to set out the categories, purposes and retention, a student-data rider carries the state-law terms, and both are signed before a single student uses the service. Section A.2 of the US K-12 Terms lists the five conditions in full. Nothing in this DPA authorises student processing until that is done.'}
      </p>
      <p>Where Student Data nevertheless reaches us before then:</p>
      <ul>
        <li>
          <strong>FERPA.</strong> We act as a School Official with a legitimate educational
          interest, under Customer&apos;s direct control for that purpose. Customer represents that
          its annual FERPA notification permits the designation. Student Data remains under
          Customer&apos;s control and ownership.
        </li>
        <li>
          <strong>No redisclosure</strong> except as Customer directs or the law requires, and no
          use for any other purpose.
        </li>
        <li>
          <strong>No sale, no targeted advertising, no student profiling</strong>, and no use of
          Student Data to train any model.
        </li>
        <li>
          <strong>Minimisation.</strong> On becoming aware that Student Data has reached the
          service, we will tell Customer and, on Customer&apos;s instruction, delete it.
        </li>
        <li>
          <strong>COPPA.</strong> We do not knowingly collect personal information from a child
          under 13. If we learn that we have, we delete it and notify Customer.
        </li>
        <li>
          <strong>State law.</strong> Where SOPIPA, AB 1584, New York Education Law § 2-d, Illinois
          SOPPA or an equivalent applies to Customer, the required terms — including any parents&apos;
          bill of rights — are added by rider before the service is used, and in every case before
          any student uses it.
        </li>
      </ul>

      <h2 id="subprocessors">5. Sub-processors</h2>
      <p>
        Customer authorises us to engage sub-processors for hosting, database, object storage,
        email delivery, payment processing, model inference and captcha. Each is bound by written
        terms no less protective than this DPA, and we remain responsible for their performance.
      </p>
      <p>
        A current, named list is available from <strong>{COMPANY.privacyEmail}</strong>. We give at
        least <strong>30 days&apos; notice</strong> before adding a sub-processor that processes
        Customer Personal Data. Customer may object on reasonable data protection grounds within
        that period; if we cannot offer an alternative, Customer may terminate the affected part of
        the service and we refund fees prepaid for the unused term.
      </p>

      <h2 id="requests">6. Individual requests and assistance</h2>
      <ul>
        <li>
          <strong>We forward requests to Customer.</strong> If a parent, student, staff member or
          anyone else asks us directly to access, correct or delete data we hold for Customer, we
          pass the request to Customer rather than answering it, unless Customer has instructed us
          otherwise.
        </li>
        <li>
          <strong>We assist Customer in responding</strong>, taking into account the nature of the
          processing, and ordinarily within 30 days of Customer&apos;s request.
        </li>
        <li>
          <strong>Users can act for themselves</strong> too: every account can export everything we
          hold for it and delete it, from the user&apos;s own settings page.
        </li>
        <li>
          <strong>We assist with data protection impact assessments</strong> and with consultations
          with a supervisory authority, where the processing requires it.
        </li>
        <li>
          <strong>Law enforcement and legal demands.</strong> Where we receive a demand for
          Customer Personal Data we will, unless legally prohibited, notify Customer and give it
          the opportunity to respond before we do.
        </li>
      </ul>

      <h2 id="security">7. Security</h2>
      <p>
        We implement appropriate technical and organisational measures, summarised in Schedule 2,
        and will not materially reduce them during the term. Customer is responsible for the
        security of its own devices, accounts and administrative credentials.
      </p>

      <h2 id="breach">8. Security breaches</h2>
      <p>
        We will notify Customer of a Security Breach affecting Customer Personal Data{' '}
        <strong>without undue delay, and within 72 hours</strong> of becoming aware of it. The
        notice will describe what we know: the nature of the breach, the categories and approximate
        volume of data, the likely consequences, and the measures taken or proposed. We will
        cooperate with Customer&apos;s investigation and with any notification Customer must make.
      </p>
      <p>
        <strong>Notifying affected individuals and regulators is Customer&apos;s decision and
        responsibility</strong> where Customer is the controller; we will not make a notification
        about Customer&apos;s data without telling Customer first, unless the law requires us to.
      </p>

      <h2 id="audits">9. Audits</h2>
      <p>
        We will make available the information reasonably necessary to demonstrate compliance with
        this DPA, and will respond to a reasonable security questionnaire once per year. A SOC 2
        report and an independent penetration test are on our roadmap and are not yet in hand — see
        Schedule 2 — and we will say where they stand rather than offer a substitute. Where an audit beyond documentation is
        required by law, it will be at Customer&apos;s cost, on 30 days&apos; notice, no more than
        once a year, during business hours, and without access to other customers&apos; data.
      </p>

      <h2 id="retention">10. Retention, return and deletion</h2>
      <ul>
        <li>
          We keep Customer Personal Data for as long as needed to provide the service, and for the
          periods in section 9 of the <Link href="/privacy">Privacy Policy</Link>.
        </li>
        <li>
          <strong>Within 30 days of the end of the agreement</strong>, we return or delete Customer
          Personal Data at Customer&apos;s choice, except what we must retain by law — financial
          and tax records, and security and audit logs — which is retained for no longer than
          required and stays subject to this DPA while we hold it.
        </li>
        <li>
          Backups are deleted on their ordinary cycle; while they exist they are encrypted and are
          not accessed except to restore the service.
        </li>
        <li>
          A user&apos;s own deletion of their account removes their personal content and anonymises
          their record, independently of anything Customer asks for.
        </li>
      </ul>

      <h2 id="transfers">11. Location and transfers</h2>
      <p>
        We process in the United States and may use sub-processors elsewhere; the current list
        names where each one processes. Where data is transferred out of a jurisdiction that
        restricts transfers, we rely on an appropriate transfer mechanism and will enter standard
        contractual clauses on request. Customer may ask us, before signing, to confirm whether a
        US-only processing configuration is available for its order.
      </p>

      <h2 id="liability">12. Liability and term</h2>
      <p>
        This DPA takes effect when the agreement does and ends when the last of Customer Personal
        Data has been returned or deleted. Liability under it is subject to the limits in section L
        of the <Link href="/k12-terms">US K-12 Terms</Link>, except where applicable data
        protection law provides otherwise. It is governed by the law stated in section J of those
        terms.
      </p>

      <h2 id="schedule-1">Schedule 1 — Details of processing</h2>
      <TableScroll label="Table"><table>
        <tbody>
          <tr>
            <td>
              <strong>Subject matter</strong>
            </td>
            <td>Provision of the {LEGAL.product} service to Customer&apos;s staff users.</td>
          </tr>
          <tr>
            <td>
              <strong>Duration</strong>
            </td>
            <td>The term of the agreement, plus the deletion period in section 10.</td>
          </tr>
          <tr>
            <td>
              <strong>Nature and purpose</strong>
            </td>
            <td>
              Hosting, storage, transmission to a model provider for inference, safety
              classification and human escalation review, support, billing, and security logging.
            </td>
          </tr>
          <tr>
            <td>
              <strong>Categories of data subject</strong>
            </td>
            <td>
              Customer&apos;s adult staff users. Incidentally, third parties those users describe —
              a spouse, a family member, and in rare cases a student.
            </td>
          </tr>
          <tr>
            <td>
              <strong>Categories of personal data</strong>
            </td>
            <td>
              Account and profile data; authentication data; conversation content, journal entries
              and case profile fields; escalation and safety records; support correspondence;
              billing records; security and audit logs; device and connection data.
            </td>
          </tr>
          <tr>
            <td>
              <strong>Special category / sensitive data</strong>
            </td>
            <td>
              Likely, by the nature of the service: religious belief, health and mental health
              information, sex life and relationships, and information about safety and abuse.
              Handled under the safeguards in Schedule 2 and section 2 of the{' '}
              <Link href="/privacy">Privacy Policy</Link>.
            </td>
          </tr>
          <tr>
            <td>
              <strong>Student Data</strong>
            </td>
            <td>
              None under the service as licensed today: no student accounts, and nothing collected
              from students. Section 4 governs anything that arrives anyway, and this row is
              amended — before any student uses the service — when the student-facing service
              described in section A.2 of the US K-12 Terms is available.
            </td>
          </tr>
        </tbody>
      </table></TableScroll>

      <h2 id="schedule-2">Schedule 2 — Security measures</h2>
      <p>What is in place today:</p>
      <ul>
        <li>All traffic encrypted in transit; sensitive fields encrypted at rest.</li>
        <li>Passwords hashed with bcrypt and never stored in readable form.</li>
        <li>
          A six-digit emailed code as a second factor before any dashboard can be reached, expiring
          after five minutes and usable once.
        </li>
        <li>
          Row-level isolation on the sensitive tables, so an account reads its own records through
          a restricted database role rather than an elevated one.
        </li>
        <li>
          Role-based access control across portals, with administrative pages gated on explicit
          grants rather than on job title.
        </li>
        <li>
          Least-privilege access to production data, audit-logged; identity reveals on escalated
          cases are rate-limited and written to an append-only record.
        </li>
        <li>Rate limiting and captcha on authentication endpoints.</li>
        <li>Security and audit logs retained for up to 24 months.</li>
        <li>Encrypted backups, with restoration tested as part of release procedure.</li>
      </ul>
      <p>
        <strong>What is on the roadmap and not yet in hand:</strong> a SOC 2 Type I or Type II
        report, ISO 27001 certification, and an independent penetration test. We are an early-stage
        company and we intend to hold all three; today we hold none of them, and we would rather a
        reviewer heard that from this page than inferred it later. In the meantime the controls
        above are real, and the{' '}
        <Link href="/responsible-disclosure">Responsible Disclosure Policy</Link> is a published
        route for anyone who finds a hole in them.
      </p>
      <p>
        If Customer&apos;s procurement rules require one of those reports now, tell us before
        signing and we will tell you where it stands and when we expect it. We will answer a
        security questionnaire honestly rather than claim an audit we have not had &mdash; a claim
        that would not survive the first time somebody asked for the report.
      </p>

      <h2 id="contact">Contact</h2>
      <p>
        Data protection, sub-processor lists, riders and questionnaires:{' '}
        <strong>{COMPANY.privacyEmail}</strong>
        <br />
        Orders and licensing: <strong>{COMPANY.supportEmail}</strong>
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
