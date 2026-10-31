import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY } from '@/lib/company'
import { LEGAL } from '@/lib/legal'

/**
 * The index of everything we publish, and the one page a regulator, a
 * procurement reviewer or a church's lawyer can be sent to.
 *
 * It exists because the footer is not a usable index: ten links in a row say
 * nothing about which document answers which question, and the reader who
 * needs this page is the one who does not yet know whether their question is a
 * licensing question or a privacy one. Each entry here says what the document
 * decides, so the choice can be made before the click.
 *
 * Deliberately NOT a copy of the policy list in src/lib/footer-links.ts. That
 * list is navigation and must stay machine-checkable against the middleware;
 * this page is prose about each document, and the two are checked against each
 * other in __tests__/legal-footer-links.test.ts so a published policy cannot
 * be missing from either.
 */
export const metadata: Metadata = {
  title: 'Legal · MyVow',
  description:
    'Every MyVow policy in one place: the Site Terms, the Terms & Conditions, the License, the Responsible AI Policy, the Privacy Policy, the cookie inventory, the Notice of Privacy Practices and the Refund Policy.',
}

interface PolicyEntry {
  href: string
  label: string
  /** What this document decides, so a reader can pick without opening it. */
  blurb: string
}

const SECTIONS: { heading: string; intro: string; entries: PolicyEntry[] }[] = [
  {
    heading: 'The agreements',
    intro: 'What you agree to, in the order you meet it.',
    entries: [
      {
        href: '/site-terms',
        label: 'Site Terms',
        blurb:
          'For reading the website, with or without an account: what you may do with these pages, what our published material is not, and the disclaimers on our funding and model pages.',
      },
      {
        href: '/terms',
        label: 'Terms & Conditions',
        blurb:
          'The contract with an account holder: eligibility, your account, what ChatRestore is not, acceptable use and conduct, subscriptions and billing, liability, and how disputes are handled.',
      },
      {
        href: '/license',
        label: 'License',
        blurb:
          'What you may do with what we sell: the grant on individual plans, how seats and church plans work, what no plan includes, who owns the model output, and the third-party licences underneath.',
      },
      {
        href: '/refund',
        label: 'Refund Policy',
        blurb:
          'When money comes back, how a dispute between a buyer and a seller is decided, and the evidence it is decided on.',
      },
    ],
  },
  {
    heading: 'Privacy and data',
    intro: 'What we hold, who can see it, and what you can make us do about it.',
    entries: [
      {
        href: '/privacy',
        label: 'Privacy Policy',
        blurb:
          'Everything we collect and why, our legal basis for each purpose, our sub-processors, international transfers, retention, security, automated decision-making, and your rights with the timescales we answer in.',
      },
      {
        href: '/cookie-preferences',
        label: 'Cookie Preferences',
        blurb:
          'Every cookie we actually set, why there is no consent banner, and the controls that genuinely exist. We run no analytics, advertising or cross-site tracking cookies.',
      },
      {
        href: '/npp',
        label: 'Notice of Privacy Practices',
        blurb:
          'The HIPAA notice for care with a licensed clinical therapist on MyVow. It covers the clinical lane only, and it is the sealed notice members acknowledge — not a second, hand-written version.',
      },
    ],
  },
  {
    heading: 'How the AI is governed',
    intro: 'The commitments behind the part of the product that talks to people in crisis.',
    entries: [
      {
        href: '/responsible-ai',
        label: 'Responsible AI Policy',
        blurb:
          'How ChatRestore is built and what is not built yet, what the safety layer does, what the model is never allowed to decide, what we do and do not train on, how we report evaluations, and how to report a harmful response.',
      },
    ],
  },
]

export default function LegalIndexPage() {
  return (
    <LegalPage
      selfHref="/legal"
      usesEntityDetails={false}
      title="Legal"
      subtitle="Every policy we publish, and what each one decides. If you are not sure which document answers your question, the descriptions below are written so you can tell before you open one."
    >
      <h2 id="entity">Who you are dealing with</h2>
      <p>
        {LEGAL.product} is operated by <strong>{COMPANY.legalName}</strong>, a{' '}
        {COMPANY.entityType}. A Delaware public benefit corporation is mission-locked: the board is
        required by statute to weigh the stated public benefit alongside shareholder return.
      </p>
      <p>
        {COMPANY.address.line1}, {COMPANY.address.line2}
        <br />
        {COMPANY.address.city}, {COMPANY.address.region} {COMPANY.address.postalCode},{' '}
        {COMPANY.address.country}
        <br />
        {COMPANY.phone.display}
      </p>

      {SECTIONS.map((section) => (
        <section key={section.heading}>
          <h2 id={section.heading.toLowerCase().replace(/[^a-z]+/g, '-')}>{section.heading}</h2>
          <p>{section.intro}</p>
          <dl>
            {section.entries.map((entry) => (
              <div key={entry.href}>
                <dt>
                  <Link href={entry.href}>
                    <strong>{entry.label}</strong>
                  </Link>
                </dt>
                <dd>{entry.blurb}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}

      <h2 id="which-mailbox">Which mailbox to write to</h2>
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

      <h2 id="before-proceedings">Before you start proceedings</h2>
      <p>
        If you have a dispute with us, please write to <strong>{COMPANY.supportEmail}</strong> first.
        Most are resolved that way, and section 16 of the{' '}
        <Link href="/terms">Terms &amp; Conditions</Link> asks for it before formal steps. It is a
        request, not a waiver: nothing on this page takes away a right you have under the law where
        you live, including the right to complain to your data protection supervisory authority or
        to bring proceedings in your own country.
      </p>
    </LegalPage>
  )
}
