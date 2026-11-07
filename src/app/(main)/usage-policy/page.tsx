import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'

/**
 * What everybody may and may not do with MyVow, in one list.
 *
 * Why it exists separately from the agreements. The conduct rules are
 * currently spread across section 5 of /terms (acceptable use, written for an
 * account holder) and section 10 of /responsible-ai (prohibited uses, written
 * about the model). Neither reaches a church administrator provisioning two
 * hundred seats, a coach using the product inside their practice, or a school
 * district buying it for staff -- and all three of those now have agreements
 * of their own that need one conduct list to point at. This is that list, and
 * each agreement incorporates it by reference.
 *
 * The high-risk section is the part that is specific to this product rather
 * than copied from the genre. ChatRestore speaks to people about marriage,
 * safety, children and faith, and the harm it can do is not "a wrong answer"
 * -- it is a custody decision taken on a model's reading of a conversation, or
 * a spouse handed a transcript. Section 3 is written to make the qualified
 * human a condition of use rather than a recommendation.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/usage-policy') },
  title: 'Usage Policy · MyVow',
  description:
    'What you may and may not do with MyVow and ChatRestore: the universal standards that apply to everyone, the conditions on high-risk uses, extra rules for organisations, and how we enforce them.',
}

export default function UsagePolicyPage() {
  return (
    <LegalPage
      selfHref="/usage-policy"
      usesEntityDetails={false}
      title="Usage Policy"
      subtitle="One conduct list for everyone who uses MyVow — members, coaches, churches, practices and schools. It forms part of every agreement we have, and breaking it is grounds to suspend access."
    >
      <h2 id="scope">1. Who this applies to</h2>
      <p>
        Everyone. Individual members, people reading the website without an account, coaches and
        counsellors listed on Matrimony+, churches and ministries on a church plan, organisations
        on commercial seats, schools and districts, and anyone a customer gives access to.
      </p>
      <p>
        This policy is incorporated into our <Link href="/terms">Terms &amp; Conditions</Link>, the{' '}
        <Link href="/consumer-terms">Consumer Terms</Link>, the{' '}
        <Link href="/commercial-terms">Commercial Terms</Link> and the{' '}
        <Link href="/k12-terms">US K-12 Terms</Link>. Where you hold access through an
        organisation, that organisation is responsible for its users&apos; compliance as well as its
        own.
      </p>
      <p>
        A separate document governs how the model itself is built and constrained: the{' '}
        <Link href="/responsible-ai">Responsible AI Policy</Link> says what the safety layer does,
        what the model is never allowed to decide, and how to report a harmful response. This page
        is about what <em>people</em> may do with the product.
      </p>
      <p>
        <strong>A blocked answer is not a violation.</strong> The safety layer refuses and
        redirects constantly, and most refusals are a classifier being careful, not a person
        misbehaving. Being refused does not put you in breach of anything. Deliberately working to
        defeat the refusal does.
      </p>

      <h2 id="universal">2. Universal standards</h2>
      <p>These apply to every use of MyVow, without exception.</p>

      <h3>2.1 Do not use MyVow to harm another person</h3>
      <ul>
        <li>
          <strong>No coercive control.</strong> Do not use the product, or anything it produces, to
          monitor, track, pressure, intimidate, isolate or frighten a partner, former partner, or
          anyone else. Do not use it to build a case against a spouse, to script an interrogation,
          or to work out what they are hiding.
        </li>
        <li>
          <strong>No account under someone else&apos;s name</strong>, and no use of another
          person&apos;s account. Do not create an account for your spouse, your child or a
          congregant in order to read what they write in it.
        </li>
        <li>
          <strong>Do not submit another person&apos;s private information</strong> — their
          messages, photographs, medical details, location history or phone contents — in order to
          have it analysed. Describing your own situation necessarily involves other people, and
          that is expected and fine; uploading a partner&apos;s data for processing is not.
        </li>
        <li>
          <strong>No harassment, threats, hateful conduct, sexual content involving minors</strong>,
          or content that sexualises, exploits or endangers a child. Child sexual abuse material is
          reported to the authorities.
        </li>
        <li>
          <strong>Do not identify, locate or expose</strong> another member, a coach, a counsellor
          or a staff member from what you see in the product, including in groups and community
          spaces.
        </li>
      </ul>

      <h3>2.2 Do not break the law with it</h3>
      <ul>
        <li>No unlawful activity, and no facilitating one.</li>
        <li>
          No fraud, impersonation, forged documents, or misrepresenting what the product said in
          order to obtain money, custody, a visa, an insurance payment or a judgment.
        </li>
        <li>No infringement of anyone&apos;s intellectual property or confidentiality obligations.</li>
        <li>
          No weapons, violence, extremism, trafficking, controlled substances, malware or attacks on
          infrastructure. None of this is what the product is for, and all of it is prohibited
          anyway.
        </li>
      </ul>

      <h3>2.3 Do not attack or abuse the platform</h3>
      <ul>
        <li>
          No probing, scanning or circumventing our security controls, except under our{' '}
          <Link href="/responsible-disclosure">Responsible Disclosure Policy</Link>, which tells you
          how to do it with our permission.
        </li>
        <li>
          No scraping, bulk extraction, or automated access outside an interface we provide for it.
        </li>
        <li>
          <strong>No training on our output.</strong> Do not use ChatRestore responses to train,
          fine-tune or distil another model, and do not build a competing service out of them.
        </li>
        <li>
          No jailbreaking, prompt injection, or deliberate attempts to defeat the safety layer or
          the Scripture grounding.
        </li>
        <li>
          No sharing credentials, reselling access, or evading a suspension — including by opening
          a new account.
        </li>
        <li>
          No sexually explicit generation. Marriage includes intimacy and the product discusses it
          pastorally; it is not an erotica generator.
        </li>
      </ul>

      <h3>2.4 Do not misrepresent what it is</h3>
      <ul>
        <li>
          <strong>Do not present ChatRestore output as a human&apos;s work.</strong> If you pass it
          on to a congregant, a client or a member of your family, say where it came from.
        </li>
        <li>
          <strong>Do not present it as professional advice.</strong> It is not therapy, not a
          diagnosis, not legal or financial advice, and not a clinical opinion — and no plan or
          seat changes that.
        </li>
        <li>No claiming an endorsement, accreditation or partnership with {LEGAL.product} that you do not have.</li>
      </ul>

      <h2 id="high-risk">3. High-risk uses, and the conditions on them</h2>
      <p>
        Some decisions change a person&apos;s life, and a model&apos;s reading of a conversation is
        not an acceptable basis for making one. Where an output would feed into a decision of the
        kinds below, these conditions are part of your permission to use the product.
      </p>

      <h3>3.1 A qualified human decides, every time</h3>
      <p>
        Do not use a ChatRestore output as the basis for a decision about any of the following
        unless a qualified person has reviewed it and is accountable for the decision:
      </p>
      <ul>
        <li>Whether someone is safe, or whether a safeguarding referral is needed</li>
        <li>Custody, residence, contact with children, or a child protection determination</li>
        <li>Separation, divorce, finances, property or any other legal step</li>
        <li>A clinical assessment, a diagnosis, a treatment plan, or medication</li>
        <li>Church discipline, a membership decision, or removal from a ministry role</li>
        <li>Employment, a volunteering role, housing, credit or insurance</li>
      </ul>
      <p>
        The person affected should be told that an AI tool was involved. For churches and
        organisations, this is not advice we are offering — it is a condition of the plan.
      </p>

      <h3>3.2 Not a crisis service, and never the only line</h3>
      <p>
        Do not deploy MyVow as a crisis line, a safeguarding rota, an out-of-hours duty service, or
        the only route by which a person in danger can reach help. The safety layer is built to stop
        the conversation and hand over to a person; an organisation with nobody to hand over to has
        no escalation path, and offering the product in those circumstances is a misuse of it.
      </p>

      <h3>3.3 Children and minors</h3>
      <p>
        MyVow accounts are for adults aged 18 or over. Do not give a minor access to an account, and
        do not use the product to counsel a child. Where a school or district holds a licence, the{' '}
        <Link href="/k12-terms">US K-12 Terms</Link> apply and the position today is the same: staff
        accounts, and no student accounts.
      </p>
      <p>
        <strong>A service built for K-12 students is in development.</strong> It is not covered by
        this paragraph when it arrives: it will have its own safety thresholds, its own escalation
        route and its own terms, and section A.2 of the{' '}
        <Link href="/k12-terms">US K-12 Terms</Link> lists what has to be in place before a student
        uses it. Until then, giving a minor access to the adult product is a breach of this policy
        and not an early start on that.
      </p>

      <h3>3.4 Clinical care is a separate lane</h3>
      <p>
        Care delivered by a licensed clinician on MyVow runs under the{' '}
        <Link href="/npp">Notice of Privacy Practices</Link> and the clinician&apos;s own
        professional obligations. Do not route clinical work through the general product to avoid
        those obligations, and do not put protected health information into a general ChatRestore
        conversation on a patient&apos;s behalf.
      </p>

      <h2 id="organisations">4. Extra rules for organisations</h2>
      <p>
        If you hold seats, a church plan, or a school licence, these are yours as well as your
        users&apos;:
      </p>
      <ul>
        <li>
          <strong>Tell your users what this is.</strong> Anyone you provision must be told, before
          they use it, that they are talking to an AI tool, who can see an escalated case, and that
          it is not therapy.
        </li>
        <li>
          <strong>Do not read your people&apos;s conversations.</strong> Holding a title does not
          grant access to a member&apos;s conversations, journal or case file. Escalated cases reach
          your care team as a pseudonymous brief, and revealing an identity is a separate, logged
          and rate-limited action. Do not pressure a member into handing over their own transcript
          either.
        </li>
        <li>
          <strong>Have somewhere to escalate to.</strong> A named person, reachable, who can act on
          a flagged case.
        </li>
        <li>
          <strong>Keep access current.</strong> Remove seats when people leave, and tell us when
          an administrator changes.
        </li>
        <li>
          <strong>You are responsible for your users.</strong> A breach of this policy by someone
          you provisioned is a breach by you.
        </li>
      </ul>

      <h2 id="enforcement">5. How we enforce this</h2>
      <p>
        We may remove content, restrict a feature, suspend an account, suspend an organisation, or
        terminate access. We act proportionately where we can and immediately where someone is at
        risk — a credible threat to another person, or use of the product for coercive control, is
        grounds to suspend first and ask questions afterwards.
      </p>
      <p>
        Where a suspension is not an emergency, we will tell you what we are relying on and you may
        reply; write to <strong>{COMPANY.supportEmail}</strong>. We may report conduct to the
        authorities where the law requires it or where there is a risk to life, and the
        circumstances in which we disclose data to law enforcement are set out in the{' '}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>
      <p>
        Suspension for breach of this policy does not entitle you to a refund of fees for the
        remaining term. The <Link href="/refund">Refund Policy</Link> governs what is refundable.
      </p>

      <h2 id="reporting">6. Reporting a breach of this policy</h2>
      <ul>
        <li>
          <strong>Someone being harmed, or a threat</strong> — write to{' '}
          <strong>{COMPANY.supportEmail}</strong>. If there is immediate danger, call your local
          emergency number first; in the US that is 911, and the National Domestic Violence Hotline
          is 1-800-799-7233.
        </li>
        <li>
          <strong>A harmful or unsafe model response</strong> — the route is in the{' '}
          <Link href="/responsible-ai">Responsible AI Policy</Link>.
        </li>
        <li>
          <strong>A security vulnerability</strong> — the{' '}
          <Link href="/responsible-disclosure">Responsible Disclosure Policy</Link>.
        </li>
        <li>
          <strong>A privacy concern</strong> — <strong>{COMPANY.privacyEmail}</strong>.
        </li>
        <li>
          <strong>Anything else</strong> — <Link href="/contact">the contact form</Link>.
        </li>
      </ul>

      <h2 id="changes">7. Changes</h2>
      <p>
        We may update this policy as the product changes and as we learn how it is misused. Material
        changes are notified the way the agreement you hold says changes are notified. Continuing to
        use MyVow after a change takes effect is acceptance of it.
      </p>
    </LegalPage>
  )
}
