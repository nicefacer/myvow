import { redirect } from 'next/navigation'

/**
 * The public posting of the Notice of Privacy Practices, now served as the
 * annexe at /privacy#clinical-npp.
 *
 * 45 CFR 164.520(c)(3) requires the notice to be posted on the website. It
 * still is: section 16 of the Privacy Policy renders the sealed, clinical-only
 * document straight from the disclosure ledger -- the same row /privacy-notice
 * renders and binds an acknowledgement to -- so there is still exactly ONE
 * notice and no hand-written copy of it anywhere.
 *
 * This route must therefore keep working rather than being deleted. It is the
 * address that was published for the notice, the sealed notice and the BAA
 * name a posting on the website, and a regulator following a cited URL to a
 * 404 is the exact failure the posting requirement exists to prevent.
 *
 * /privacy-notice is untouched and is still a separate page: it is where the
 * clinical gate sends a member, and it records an acknowledgement bound to the
 * sealed hash. This one records nothing, which is why it can be a redirect and
 * that one cannot.
 */
export default function NoticeOfPrivacyPracticesPage() {
  redirect('/privacy#clinical-npp')
}
