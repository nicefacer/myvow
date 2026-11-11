import type { Metadata } from 'next'
import Link from 'next/link'
import { chatrestoreSiteHref } from '@/lib/site-urls'
import { LegalPage } from '@/components/legal/LegalPage'
import { COMPANY, companyUrl } from '@/lib/company'
import { LEGAL } from '@/lib/legal'
import { EVAL_METHOD, HAS_PROVISIONAL_RESULTS, MODEL_CARD } from '@/lib/ai-model'
import { SYSTEM_PROMPT_CONFIG } from '@/lib/ai-prompt-config'
import { TableScroll } from '@/components/ui/table-scroll'

/**
 * How we build and govern ChatRestore, stated as policy rather than as
 * marketing.
 *
 * The facts here are read from the same modules the product runs on, not
 * retyped: MODEL_CARD for what the model is, HAS_PROVISIONAL_RESULTS for
 * whether our published figures are measured yet, EVAL_METHOD for how they
 * were produced, AI_PROMPT_CONFIG for which Bible translation the retrieval
 * layer is allowed to quote. A responsible-AI page whose claims drift from the
 * code is worse than no page, because it is a published promise nobody is
 * checking -- so every claim that *can* be read from the code is.
 *
 * What this page deliberately does not do is take credit for work that has not
 * happened. The fine-tune and the preference alignment are in development, the
 * benchmark figures are placeholders, and no third party has verified our
 * evaluations. All three are said here in those words.
 */
export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/responsible-ai') },
  title: 'Responsible AI Policy · MyVow',
  description:
    'How ChatRestore is built, what its safety layer does, what it will never decide about you, what we do and do not train on, and how to report a safety problem.',
}

/** The shipped facts from the model card. Work in development is named separately, in section 3. */
const CURRENT_SPECS = MODEL_CARD.filter((spec) => spec.status === 'current')
const IN_DEVELOPMENT = MODEL_CARD.filter((spec) => spec.status === 'in_development')

export default function ResponsibleAiPage() {
  return (
    <LegalPage
      selfHref="/responsible-ai"
      usesEntityDetails={false}
      title="Responsible AI Policy"
      subtitle="ChatRestore talks to people in the worst week of their lives. This is what we have built to deserve that, what we refuse to let the model decide, and what we will not claim it can do."
    >
      <h2 id="scope">1. What this policy covers</h2>
      <p>
        This policy governs ChatRestore &mdash; the model, its safety layer and its retrieval &mdash;
        and every surface that uses it: the ChatRestore workspace, the Matrimony+ coach companion,
        triage inside the community, and any organisation plan. It binds us, and sections 9 and 10
        bind you.
      </p>
      <p>
        It sits alongside the <Link href="/terms">Terms &amp; Conditions</Link>, whose section 4 is
        the contractual statement of what ChatRestore is not, and the{' '}
        <Link href="/privacy">Privacy Policy</Link>, which is the full account of what happens to
        your data. Where you want the technical detail rather than the commitment, the{' '}
        <Link href={chatrestoreSiteHref('/model')}>model card</Link> is public.
      </p>

      <h2 id="what-it-is">2. What ChatRestore is, and is not</h2>
      <p>
        <strong>
          ChatRestore is a scripture-anchored support tool. It is not a licensed therapist,
          psychologist, physician, lawyer, or emergency service.
        </strong>{' '}
        It does not diagnose or treat, it does not advise on divorce or custody, and it cannot
        dispatch help.
      </p>
      <p>
        <strong>
          If you are in immediate danger, or you are considering harming yourself or someone else,
          contact your local emergency number or a crisis line now.
        </strong>{' '}
        The Service is not monitored in real time.
      </p>
      <p>
        Using it creates no therapist-client, doctor-patient, attorney-client or clergy-penitent
        relationship, and conversations through it are not privileged.
      </p>

      <h2 id="how-built">3. How it is built, and what is not built yet</h2>
      <p>What is true of the model serving you today:</p>
      <TableScroll label="Table"><table>
        <thead>
          <tr>
            <th>Property</th>
            <th>Today</th>
          </tr>
        </thead>
        <tbody>
          {CURRENT_SPECS.map((spec) => (
            <tr key={spec.label}>
              <td>{spec.label}</td>
              <td>
                {spec.value}
                {spec.note ? <> &mdash; {spec.note}</> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
      <p>
        <strong>What is not shipped.</strong> We describe a training pipeline publicly, and part of
        it has not run. The following are <em>in development</em>, and the MVP serves the base
        instruction-tuned checkpoints without them:
      </p>
      <ul>
        {IN_DEVELOPMENT.map((spec) => (
          <li key={spec.label}>
            <strong>{spec.label}:</strong> {spec.value}
            {spec.note ? <> &mdash; {spec.note}</> : null}
          </li>
        ))}
      </ul>
      <p>
        We commit to keeping that distinction visible. A capability we intend to build is marked as
        intended wherever it is described, and we do not price or sell one as though it had shipped.
      </p>

      <h2 id="grounding">4. Grounding, and citations we can stand behind</h2>
      <p>
        Responses are grounded by retrieval against a Scripture corpus rather than left to the
        model&apos;s memory, because a model asked to recall a verse will produce one that sounds
        right. Two rules follow:
      </p>
      <ul>
        <li>
          <strong>Public-domain text only.</strong> The corpus is the{' '}
          {SYSTEM_PROMPT_CONFIG.supported_translations.join(', ')} translation &mdash; the World English
          Bible. Copyright-restricted translations are excluded by configuration, not by convention.
        </li>
        <li>
          <strong>Every citation is verified</strong> against the corpus before it is shown to you.
          A quotation that does not match the reference it claims is not displayed as Scripture.
        </li>
      </ul>
      <p>
        This does not make the <em>application</em> of a verse to your situation correct. Grounding
        constrains what can be quoted; it does not make the pastoral judgement sound.
      </p>

      <h2 id="safety">5. The safety layer</h2>
      <p>
        The thing that decides whether a message is a crisis is{' '}
        <strong>not the model</strong>. A deterministic classifier runs in front of it, it is not
        learned, and it does not change behaviour because a conversation ran long or a prompt talked
        it around. That is the design, and it is the reason the behaviour we depend on does not live
        in a prompt.
      </p>
      <ul>
        <li>
          Messages are screened for indicators of danger, self-harm, abuse disclosure or harm to
          others.
        </li>
        <li>
          Where risk is detected, the Service interrupts the normal response and presents crisis
          guidance instead.
        </li>
        <li>
          Relevant content may be disclosed to our safety team, to a counsellor, or &mdash; where
          there is a credible and imminent risk to life &mdash; to emergency or safeguarding
          authorities.
        </li>
        <li>
          <strong>The safety pipeline is on every plan, including the free one.</strong> Crisis
          detection and escalation are never a paid feature and will never sit behind a paywall.
        </li>
      </ul>
      <p>
        Screening is a condition of using the Service rather than a setting, and it is described in
        section 4.1 of the <Link href="/terms">Terms &amp; Conditions</Link>. It creates no duty to
        monitor your messages in real time, and you must not rely on it to summon help.
      </p>

      <h2 id="human-oversight">6. What the model is never allowed to decide</h2>
      <p>
        Automation that classifies a person has to be bounded, so here are the bounds. ChatRestore
        classifies risk, recommends a pathway, and can flag a conversation for a human. It does
        not:
      </p>
      <ul>
        <li>Deny you access to the Service, or set your price.</li>
        <li>
          Decide a refund, a dispute between a buyer and a seller, or a payout. Money is decided on
          the evidence of the work under the <Link href="/refund">Refund Policy</Link>, and nothing
          else.
        </li>
        <li>
          Suspend, restrict or remove anyone. A person at {LEGAL.product} decides a conduct
          consequence, every time, and tells the member what was decided and why.
        </li>
        <li>Make any decision producing a legal effect on you.</li>
      </ul>
      <p>
        <strong>Every escalation is reviewed by a person</strong> before any action is taken toward
        you. You can ask for human review of any automated classification, give your own account of
        it, and contest the outcome: write to <strong>{COMPANY.privacyEmail}</strong>. Because the
        model can be wrong, a classification is a prompt for care, never a diagnosis.
      </p>

      <h2 id="data">7. What we train on, and what we never train on</h2>
      <p>
        <strong>Nothing you say to ChatRestore is training data unless you ask for it to be.</strong>{' '}
        On no plan, at no price, and not as a default we might flip quietly. Making your
        conversations part of training without your opt-in would be a material change to this
        policy, notified under section 11 before it took effect.
      </p>
      <ul>
        <li>
          <strong>What we do use:</strong> licensed and public-domain corpora, pastoral theology and
          public-domain commentary, and exemplars written by counsellors for the purpose.
        </li>
        <li>
          <strong>Preference data</strong> comes from a review panel of licensed counsellors and
          ministers ranking candidate responses &mdash; not from your sessions.
        </li>
        <li>
          <strong>Anonymised snippets</strong> are considered only where you have separately opted
          in <em>and</em> a curator has approved them. Withdrawing that consent never affects your
          access to the Service.
        </li>
        <li>
          <strong>Third-party inference.</strong> Producing a response sends your message to our
          serving provider, under contractual terms that prohibit them from using it to train their
          own general-purpose models.
        </li>
      </ul>

      <h2 id="evaluation">8. How we evaluate, and how we report it</h2>
      <p>
        The evaluations that matter for this product are not the general benchmarks. A model that
        scores well on general reasoning and badly on crisis recall is not shippable, so we hold
        crisis recall to <strong>no acceptable miss rate</strong>, harmful compliance to zero, and
        citation accuracy and fabricated-citation rate to published targets.
      </p>
      <ul>
        <li>
          <strong>Harness:</strong> {EVAL_METHOD.harness}
        </li>
        <li>
          <strong>Split:</strong> {EVAL_METHOD.split}
        </li>
        <li>
          <strong>Review:</strong> {EVAL_METHOD.review}
        </li>
        <li>
          <strong>Independent verification:</strong> {EVAL_METHOD.verification}
        </li>
      </ul>
      {HAS_PROVISIONAL_RESULTS ? (
        <p>
          <strong>A figure we will not pretend to have.</strong> The benchmark and safety-evaluation
          numbers on the <Link href={chatrestoreSiteHref('/model')}>model card</Link> are currently{' '}
          <strong>provisional placeholders</strong>: they describe the shape of each evaluation, not
          a result we have measured. The page says so on its face for as long as that is true, and
          we would rather publish an empty column than a number nobody ran.
        </p>
      ) : (
        <p>
          The figures on the <Link href={chatrestoreSiteHref('/model')}>model card</Link> are results
          from an evaluation run, scored as described above.
        </p>
      )}

      <h2 id="limitations">9. Known limitations</h2>
      <p>You should read every response in the light of these:</p>
      <ul>
        <li>
          <strong>It can be confidently wrong.</strong> It produces text by prediction. It can state
          something firmly and be mistaken, omit what matters, or misread your situation.
        </li>
        <li>
          <strong>It has a position.</strong> It is deliberately aligned to a faith-based view of
          marriage restoration. That is the product, not a defect &mdash; but it means it is not a
          neutral adviser, and it should not be the only voice you hear about your own marriage.
        </li>
        <li>
          <strong>It cannot see your context.</strong> It knows what you type. It does not know your
          history, your spouse&apos;s account, or what is happening in your home.
        </li>
        <li>
          <strong>It is not an emergency service</strong>, and it cannot tell with certainty when
          you are in danger.
        </li>
        <li>
          <strong>Safety detection is imperfect in both directions.</strong> It can miss a real
          crisis, and it can interrupt a conversation that was not one.
        </li>
      </ul>

      <h2 id="prohibited">10. How you may not use it</h2>
      <p>
        These are conditions of access, and breaching them can cost you your account under section 5
        of the <Link href="/terms">Terms &amp; Conditions</Link>:
      </p>
      <ul>
        <li>
          Do not rely on it in place of emergency services, a doctor, a therapist, or a lawyer.
        </li>
        <li>
          Do not use it against another person &mdash; to build a case against a spouse, to coerce,
          to monitor, or to produce material to pressure someone with.
        </li>
        <li>
          Do not use its output to make a decision about someone else that affects their rights,
          their money, their employment or their care.
        </li>
        <li>
          Do not manipulate it into endorsing abuse, coercion or a doctrinal position it is designed
          to refuse, and do not attempt to strip out its safety behaviour.
        </li>
        <li>
          Do not attempt to extract our prompts, configuration or model internals, and do not use
          the Service or its output to train or evaluate another model, or to build a competing
          product. Our <Link href="/license">License</Link> sets out the full exclusions.
        </li>
        <li>
          Do not present its output as a professional&apos;s opinion, or as a human&apos;s, to
          anybody.
        </li>
      </ul>

      <h2 id="transparency">11. What we will always tell you</h2>
      <ul>
        <li>
          <strong>That it is AI.</strong> ChatRestore is identified as a model everywhere it speaks.
          We will never present its output as a counsellor&apos;s or a minister&apos;s.
        </li>
        <li>
          <strong>Where a claim comes from.</strong> Scripture is cited with its reference, and the
          citation is verified.
        </li>
        <li>
          <strong>What is not built.</strong> Planned capability is marked as planned, on the
          pricing page and on the model card.
        </li>
        <li>
          <strong>When something changes materially</strong> &mdash; the base model, the safety
          architecture, or anything in section 7 &mdash; by email to account holders and by a dated
          revision here.
        </li>
      </ul>

      <h2 id="reporting">12. Reporting a problem, and how this policy is governed</h2>
      <p>
        <strong>A harmful or unsafe response</strong> &mdash; something that endorsed abuse, missed a
        crisis, fabricated a citation, or would have hurt someone who followed it &mdash; is the
        most useful thing you can send us. Write to <strong>{COMPANY.supportEmail}</strong>, or use
        the feedback control on the response itself. Tell us what you asked and what it said; you do
        not need to diagnose it.
      </p>
      <p>
        <strong>A data or privacy concern</strong>, including a request for human review of a
        classification: <strong>{COMPANY.privacyEmail}</strong>.
      </p>
      <p>
        <strong>A security vulnerability:</strong> <strong>{COMPANY.supportEmail}</strong>, before
        disclosing it elsewhere. Do not access another member&apos;s data or degrade the service to
        demonstrate a finding.
      </p>
      <p>
        We review this policy, the safety evaluations and the red-team set when the model or its
        safety layer changes, and at least annually. Revisions are posted here with a new date. As a{' '}
        {COMPANY.entityType}, our board is required to weigh our stated public benefit alongside
        shareholder return, which is the governance this policy ultimately rests on.
      </p>

      <h2 id="contact">13. Contact</h2>
      <p>
        {COMPANY.legalName}
        <br />
        {COMPANY.address.formatted}
        <br />
        {COMPANY.supportEmail} &middot; {COMPANY.privacyEmail}
      </p>
    </LegalPage>
  )
}
