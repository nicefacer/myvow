import type { Metadata } from 'next'
import Link from 'next/link'
import ReactMarkdown from 'react-markdown'
import { LegalPage } from '@/components/legal/LegalPage'
import { activeDisclosureFor } from '@/lib/consent'
import { COMPANY, companyUrl } from '@/lib/company'

/**
 * The public posting of the Notice of Privacy Practices.
 *
 * 45 CFR 164.520(c)(3) requires the notice to be posted on the website, which
 * is why the footer and every policy page link here. There is exactly ONE
 * notice: the sealed, clinical-only document in the disclosure ledger, read
 * from the same row /privacy-notice renders. This page used to carry a second,
 * hand-written, platform-wide notice that pulled non-clinical services into
 * HIPAA and disagreed with the sealed text on dates and on sharing; a posted
 * notice that differs from the one members acknowledge is worse than none.
 *
 * Why two routes and not a redirect: /privacy-notice is where the clinical
 * gate sends a member, and it records an acknowledgement bound to the sealed
 * hash. /npp is the public posting, in the same chrome as the other policies,
 * for anyone -- signed out, not a member, a regulator -- and it records
 * nothing. Both read the ledger, so they cannot show different text.
 *
 * Dynamic because the ledger, not the build, decides which version is in
 * force: a statically rendered page would keep posting v1 after v2 is seeded.
 */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/npp') },
  title: 'Notice of Privacy Practices - MyVow',
  description:
    'How health information from your sessions with a licensed clinical therapist on MyVow may be used and disclosed, and how you can get access to it.',
}

/** Where to write when the notice cannot be shown; the sealed notice names the same address. */
const PRIVACY_CONTACT = COMPANY.privacyEmail

const SUBTITLE =
  'This notice describes how health information from your care with a licensed clinical therapist on MyVow may be used and disclosed, and how you can get access to it. Please review it carefully.'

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

export default async function NoticeOfPrivacyPracticesPage() {
  let doc
  try {
    doc = await activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')
  } catch (err) {
    // Nothing seeded, or the ledger could not be read. Saying so is the only
    // honest option: any text rendered from here instead would be a notice
    // nobody sealed, which is the defect this page was rebuilt to remove.
    console.error('[npp] notice unavailable', err)
    return (
      <LegalPage
        selfHref="/npp"
        title="Notice of Privacy Practices"
        subtitle={SUBTITLE}
        dateLine="Effective date unavailable"
        usesEntityDetails={false}
      >
        <p role="alert" data-testid="npp-unavailable">
          This notice is temporarily unavailable. To get a copy, please write to{' '}
          <a href={`mailto:${PRIVACY_CONTACT}`}>{PRIVACY_CONTACT}</a>. If you are about to start a
          session with a licensed therapist, please do not begin until you have read it.
        </p>
      </LegalPage>
    )
  }

  return (
    <LegalPage
      selfHref="/npp"
      title="Notice of Privacy Practices"
      subtitle={SUBTITLE}
      dateLine={`Effective ${formatEffective(doc.effectiveFrom)} - Version ${doc.version}`}
      usesEntityDetails={false}
    >
      <div data-testid="npp-body">
        {/*
          The sealed body opens with its own level-one heading. The chrome
          already prints the page's h1, so the body's headings are stepped
          down one level rather than giving the page two.
        */}
        <ReactMarkdown
          components={{
            h1: 'h2',
            h2: 'h3',
            h3: 'h4',
          }}
        >
          {doc.bodyMarkdown}
        </ReactMarkdown>
      </div>
      <p>
        Seeing a licensed therapist through MyVow? You can record that you have received this notice
        on the <Link href="/privacy-notice">acknowledgement page</Link>.
      </p>
    </LegalPage>
  )
}
