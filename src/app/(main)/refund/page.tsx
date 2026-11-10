import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { LEGAL } from '@/lib/legal'
import { describeRefundTiming } from '@/lib/money/refund-window'
import { digitalRefundHours, refundPolicyEffectiveAt } from '@/lib/money/refund-policy'
import { refundBandCeilingBps, refundBandFloorBps } from '@/lib/money/refund-band'
import { companyUrl } from '@/lib/company'
import { TableScroll } from '@/components/ui/table-scroll'

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/refund') },
  title: 'Refund Policy · MyVow',
  description:
    'When you can get your money back from MyVow: the weekly refund cycle, full refunds, the 7-hour window on digital products, how a refund on work is settled, and how a dispute is resolved.',
}

/**
 * Every figure on this page is read from the code that enforces it -- the
 * refund band, the weekly cycle, the digital window, the effective date -- so
 * the published promise and the behaviour cannot drift apart. A policy page
 * that promises a percentage the system will not settle at is worse than no
 * page at all.
 */
const pct = (bps: number) => `${bps / 100}%`

export default function RefundPolicyPage() {
  const timing = describeRefundTiming()
  const floor = pct(refundBandFloorBps())
  const ceiling = pct(refundBandCeilingBps())
  const sellerFloor = pct(10_000 - refundBandCeilingBps())
  const sellerCeiling = pct(10_000 - refundBandFloorBps())
  const digitalHours = digitalRefundHours()
  const effective = refundPolicyEffectiveAt().toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'America/New_York',
  })

  return (
    <LegalPage
      selfHref="/refund"
      title="Refund Policy"
      subtitle="MyVow is a paid service, and most of what you pay for is somebody's work. This page sets out exactly when money comes back, how much, when it is sent, and how a disagreement about it is settled."
      // Its own date line rather than LEGAL.lastUpdated: this policy was
      // revised on its own, and a shared date would claim the other policies
      // changed with it. The effective date is on it because the sections that
      // changed supersede a published promise and bind later purchases only.
      dateLine={`Revised 20 October 2026 · the revised sections take effect ${effective}`}
    >
      <h2 id="scope">1. Scope and how to read this page</h2>
      <p>
        This policy covers everything you can pay for on {LEGAL.product}: subscription plans, day
        passes, counseling sessions, tasks, gigs, work and add-ons bought from a coach, courses,
        digital products, and shop orders. It forms part of our{' '}
        <Link href="/terms">Terms &amp; Conditions</Link>.
      </p>
      <p>
        <strong>The sections that changed take effect on {effective}.</strong> A purchase made
        before that date is governed by the policy published when you made it, including the 14-day
        cooling-off period that applied to digital purchases. We do not change the terms of a sale
        after it is completed.
      </p>
      <p>
        <strong>Your statutory rights come first.</strong> Nothing here reduces any right you have
        under consumer law where you live. Where this policy and that law differ, the law wins.
      </p>

      <h2 id="cycle">2. The weekly refund cycle</h2>
      <p>
        MyVow pays everybody who is owed money on one day a week, and refunds follow the same clock.
      </p>
      <ul>
        <li>
          Refund requests are worked <strong>{timing.worked}</strong>.
        </li>
        <li>
          The cutoff for a given week is <strong>{timing.cutoff}</strong>.
        </li>
        <li>
          Refunds are sent on <strong>{timing.sent}</strong>, and only on {timing.sent}.
        </li>
        <li>
          A request that is agreed after the cutoff is worked from the following Monday and sent on
          the next {timing.sent}.
        </li>
      </ul>
      <p>
        Refunds are settled <em>before</em> any coach or seller is paid in that run, so a refund is
        never waiting on money that has already left.
      </p>
      <p>
        Once sent, the money takes a further <strong>5&ndash;10 business days</strong> to reach your
        card or bank, depending on them rather than on us.
      </p>

      <h2 id="full-refund">3. What a full refund is</h2>
      <p>
        A full refund applies to work, a task, a gig or a session that was{' '}
        <strong>not attended to at all</strong>.
      </p>
      <p>
        A full refund returns <strong>the price you paid for the thing itself, and not the
        transaction fee</strong>. If you paid $35 plus a transaction fee, you receive $35. The fee
        is what the card networks and our payment processor charge to move money, and they keep it
        even when a payment is reversed, so we cannot return what we never held.
      </p>

      <h2 id="digital">4. Digital products are final after {digitalHours} hours</h2>
      <ul>
        <li>
          A <strong>digital product</strong> &mdash; a download, a course, a recording, anything
          delivered as a file or as access &mdash; is refundable within{' '}
          <strong>{digitalHours} hours</strong> of purchase and is final after that. A refund inside
          that window is immediate and needs no claim.
        </li>
        <li>
          <strong>Physical goods</strong> remain refundable: return them within 30 days in resalable
          condition for a refund of the item price. Return postage is yours unless the item was
          faulty or wrongly sent. Faulty or incorrect goods are refunded in full, postage both ways,
          or replaced.
        </li>
        <li>
          This replaces the 14-day cooling-off period for digital purchases made on or after{' '}
          {effective}. Earlier purchases keep it.
        </li>
      </ul>

      <h2 id="attended-work">5. Work that was attended to</h2>
      <p>
        Counseling, coaching, tasks, gigs and commissioned work are somebody&apos;s labour, and the
        rules below exist so neither side can be cheated by the other.
      </p>
      <TableScroll label="Table"><table>
        <thead>
          <tr>
            <th>What happened</th>
            <th>Back to you</th>
            <th>Kept by the seller</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Not attended to at all</td>
            <td>Everything, less the transaction fee</td>
            <td>Nothing</td>
          </tr>
          <tr>
            <td>
              Attended, with evidence the seller followed your instructions &mdash; or solved the
              problem another way and you rejected it
            </td>
            <td>
              {floor} to {ceiling}
            </td>
            <td>
              {sellerCeiling} down to {sellerFloor}
            </td>
          </tr>
          <tr>
            <td>
              Attended, but the seller did not follow your instructions, or completed less than 40%
              of the task
            </td>
            <td>Everything, less the transaction fee</td>
            <td>Nothing</td>
          </tr>
          <tr>
            <td>
              Completed as agreed, and you then remembered something, wanted more, or wanted it done
              differently
            </td>
            <td>Nothing</td>
            <td>Everything &mdash; see add-ons below</td>
          </tr>
        </tbody>
      </table></TableScroll>
      <p>
        <strong>The band is a hard limit in both directions.</strong> Neither a buyer nor a seller
        may settle at a figure outside {floor} to {ceiling} for attended work, and nor may we. The
        floor is there so a seller cannot hold out for a token refund; the ceiling is there so a
        buyer cannot take the whole fee for work that was genuinely done.
      </p>
      <p>
        <strong>Both sides have an obligation before the work starts.</strong> A buyer is expected to
        explain what they want until the seller understands it. A seller is expected to confirm they
        understand before they begin. Most disputes we see are a failure of that conversation rather
        than of the work.
      </p>

      <h2 id="add-ons">6. Add-ons, for when you want more</h2>
      <p>
        If you want something beyond what you agreed, on work that has already started, ask for an{' '}
        <strong>add-on</strong> rather than a refund. The seller decides whether to do it at no
        charge or for a fee, and you decide whether to accept. Scope that grows after the work began
        is an add-on, not a shortfall, and section 5 gives no refund for it.
      </p>

      <h2 id="disputes">7. How a refund is agreed</h2>
      <p>
        <strong>You settle it with the seller first.</strong> We are not the first step, and that is
        deliberate: the two people who made the deal know what was agreed.
      </p>
      <ol>
        <li>
          <strong>You open a claim</strong> against the order, saying what went wrong and what
          percentage you are asking for. The money stops moving the moment you do &mdash; nothing is
          paid out to the seller while a claim is open.
        </li>
        <li>
          <strong>The seller answers within 48 hours</strong>, with their account of the work, their
          evidence, and either an acceptance or a counter-offer inside the band.
        </li>
        <li>
          <strong>You accept or reject</strong> within 48 hours. An acceptance settles it with
          nobody else involved, and the figure is queued for the next {timing.sent}.
        </li>
        <li>
          <strong>If you cannot agree</strong>, or either side misses its deadline, it comes to us.
          A named member of staff reads both accounts and the evidence and decides. Every decision
          names the person who made it, and the band binds them too.
        </li>
      </ol>
      <p>
        You can raise a ticket, and talk to the seller in the claim itself, at any stage. We email
        both sides at every step, because a deadline nobody was told about is not a fair deadline.
      </p>
      <p>
        We decide a claim on the <strong>evidence of the work</strong>, and on nothing else.
      </p>

      <h2 id="conduct">8. Conduct is handled separately, and never changes the money</h2>
      <p>
        Abuse, bullying, stalking, insults, provocation, incitement, false accusations, name-calling,
        antisemitic or anti-tribal conduct, and anything else unworthy of a working partnership are
        serious. They can cost you access to {LEGAL.product}: a warning, a restriction, or removal
        from the platform. The full list is in our{' '}
        <Link href="/terms">Terms &amp; Conditions</Link>.
      </p>
      <p>
        <strong>What conduct never does is change a refund.</strong> A report about behaviour does
        not move money, and a refund decision does not consider it. If it did, an accusation would
        become a bargaining chip in every dispute &mdash; a seller losing a claim would have reason
        to report the buyer, and a buyer who wanted free work would have reason to provoke a reply.
        The two are kept apart on purpose, and a human applies any conduct consequence.
      </p>

      <h2 id="subscriptions">9. Subscriptions, passes and sessions</h2>
      <h3>9.1 Monthly plans</h3>
      <ul>
        <li>
          Cancel any time from your settings. Cancellation stops the next renewal; your access
          continues to the end of the period you have paid for.
        </li>
        <li>
          We do not routinely refund part-months, because you keep full access for the rest of the
          period.
        </li>
        <li>
          <strong>Accidental renewal.</strong> Tell us within <strong>7 days</strong> of a renewal
          charge that you meant to cancel, and if you have not meaningfully used the service in that
          period we refund it in full. We will not argue about it.
        </li>
      </ul>
      <h3>9.2 Annual plans</h3>
      <p>
        Cancel at any time and we refund the unused whole months on a pro-rata basis, less any
        discount you received for paying annually.
      </p>
      <h3>9.3 Day passes</h3>
      <p>
        A 7-day pass is consumed on first use and is not refundable once a conversation has started,
        unless the service failed (section 10). An unused pass is refundable within{' '}
        {digitalHours} hours of purchase.
      </p>
      <h3>9.4 Counseling and coaching sessions</h3>
      <ul>
        <li>
          <strong>Cancelled more than 24 hours ahead</strong> &mdash; full refund, or reschedule at
          no cost.
        </li>
        <li>
          <strong>Cancelled within 24 hours</strong> &mdash; at the coach&apos;s discretion. Many
          will reschedule; a late cancellation fee of up to 50% may apply.
        </li>
        <li>
          <strong>Missed without notice</strong> &mdash; generally not refundable.
        </li>
        <li>
          <strong>Cancelled by the coach, or the coach does not attend</strong> &mdash; full refund,
          or a rescheduled session at no cost, whichever you prefer.
        </li>
        <li>
          A session that was delivered but fell short is a claim under section 5, and the band
          applies.
        </li>
      </ul>

      <h2 id="service-failure">10. When the service fails</h2>
      <p>We refund in full, without argument, where:</p>
      <ul>
        <li>You were charged twice for the same thing.</li>
        <li>You were charged after validly cancelling.</li>
        <li>
          The service was substantially unavailable for a prolonged period during your billing
          cycle.
        </li>
        <li>A payment was made from your account fraudulently.</li>
        <li>The plan did not provide what the pricing page said it would.</li>
      </ul>
      <p>
        These are ours rather than a seller&apos;s, and the transaction fee comes back with the price
        where we are at fault.
      </p>

      <h2 id="not-refundable">11. What we generally will not refund</h2>
      <ul>
        <li>Periods where you had full access and simply did not use the service.</li>
        <li>Digital products after their {digitalHours}-hour window has passed.</li>
        <li>
          Work completed to the instructions you gave, where you later changed your mind. Use an
          add-on (section 6).
        </li>
        <li>
          Accounts terminated for a serious breach of the{' '}
          <Link href="/terms">Terms &amp; Conditions</Link>.
        </li>
        <li>
          Dissatisfaction with the substance of ChatRestore&apos;s guidance, where the service worked
          as described. It is a support tool, not a guaranteed outcome.
        </li>
        <li>Charges older than 12 months, except where the law requires otherwise.</li>
      </ul>
      <p>
        Even here, if your situation is genuinely difficult, write to us. We would rather hear from
        you than have you feel trapped.
      </p>

      <h2 id="how-to-request">12. How to ask for a refund</h2>
      <ol>
        <li>
          <strong>For work bought from a coach or a seller</strong>, open a claim on the order from
          your dashboard. That is the fastest route and the only one that can settle without us.
        </li>
        <li>
          <strong>For a digital product inside its {digitalHours}-hour window</strong>, ask from the
          order itself; it is immediate.
        </li>
        <li>
          <strong>For anything else</strong>, email <strong>{LEGAL.supportContact}</strong> from the
          address on your account, with the date, the amount and a sentence about what went wrong.
        </li>
      </ol>
      <p>
        We acknowledge within <strong>2 business days</strong>. Decisions on claims follow the
        deadlines in section 7; everything else is decided within{' '}
        <strong>10 business days</strong>.
      </p>
      <p>
        You do not have to explain anything personal to get a refund you are entitled to. &ldquo;I
        want to cancel and be refunded&rdquo; is enough.
      </p>

      <h2 id="hardship">13. Financial hardship</h2>
      <p>
        We would rather you stayed than left because of money. If a subscription has become
        unaffordable, write to <strong>{LEGAL.supportContact}</strong> and ask about hardship
        support. Depending on circumstances we can pause billing, apply a reduced rate, or move you
        to the free tier with your history intact. You do not need to document your situation to
        ask.
      </p>

      <h2 id="method-and-currency">14. How refunds are returned</h2>
      <ul>
        <li>
          Refunds go back to the original payment method. We cannot redirect them to a different
          card or account.
        </li>
        <li>
          Refunds are issued in the currency you were charged in. Where your bank converted the
          payment, the amount you receive may differ slightly because exchange rates moved &mdash;
          that difference is your bank&apos;s, not a deduction by us.
        </li>
        <li>
          Where the original payment method has expired or closed, contact your bank first; if they
          cannot accept the return, write to us and we will agree an alternative.
        </li>
        <li>
          We charge no processing fee on a refund. The transaction fee described in section 3 is not
          a fee we charge for refunding you; it is the cost of taking the payment, which is not
          returned to us.
        </li>
      </ul>

      <h2 id="deceased">15. Bereavement and incapacity</h2>
      <p>
        If an account holder has died or lost capacity, an executor or authorised representative may
        contact <strong>{LEGAL.supportContact}</strong>. We will cancel the subscription, refund the
        unused portion in full regardless of the periods above, and explain the options for the
        account&apos;s data. We will ask for reasonable proof of authority, and nothing more.
      </p>

      <h2 id="timeline">16. At a glance</h2>
      <TableScroll label="Table"><table>
        <thead>
          <tr>
            <th>Situation</th>
            <th>Outcome</th>
            <th>Window</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Work not attended to at all</td>
            <td>Price back, less the transaction fee</td>
            <td>Claim inside the order&apos;s window</td>
          </tr>
          <tr>
            <td>Work attended, quality disputed</td>
            <td>
              {floor} to {ceiling} back
            </td>
            <td>Claim inside the order&apos;s window</td>
          </tr>
          <tr>
            <td>Instructions ignored, or under 40% done</td>
            <td>Price back, less the transaction fee</td>
            <td>Claim inside the order&apos;s window</td>
          </tr>
          <tr>
            <td>Work done as agreed, mind changed</td>
            <td>No refund; buy an add-on</td>
            <td>&mdash;</td>
          </tr>
          <tr>
            <td>Digital product</td>
            <td>Full refund of the price</td>
            <td>{digitalHours} hours from purchase</td>
          </tr>
          <tr>
            <td>Physical goods, resalable</td>
            <td>Full refund of the item price</td>
            <td>30 days</td>
          </tr>
          <tr>
            <td>Accidental renewal, unused</td>
            <td>Full refund</td>
            <td>7 days of the charge</td>
          </tr>
          <tr>
            <td>Annual plan, cancelled</td>
            <td>Pro-rata for unused whole months</td>
            <td>Any time</td>
          </tr>
          <tr>
            <td>Duplicate charge, or a prolonged outage</td>
            <td>Full refund, fee included</td>
            <td>Any time</td>
          </tr>
          <tr>
            <td>Coach cancelled or did not attend</td>
            <td>Full refund or free reschedule</td>
            <td>Any time</td>
          </tr>
          <tr>
            <td>Every approved refund</td>
            <td>Sent in the weekly run</td>
            <td>{timing.sent}, after the {timing.cutoff} cutoff</td>
          </tr>
        </tbody>
      </table></TableScroll>

      <h2 id="chargebacks">17. Chargebacks</h2>
      <p>
        Please come to us before raising a chargeback with your bank. It is faster, it does not put
        your account under review while the bank investigates, and a claim under section 7 can
        settle in days.
      </p>
      <p>
        If you have already raised one, tell us and we will work with your bank. A chargeback that
        succeeds is recovered in full from the seller it concerns, including the fees the networks
        charge us for it, so raising one against a coach who did the work takes money from a person
        rather than from a company.
      </p>

      <h2 id="appeal">18. If you disagree with our decision</h2>
      <p>
        Reply to the decision and ask for it to be reviewed. A second named member of staff will
        look at it. If you remain unsatisfied, you keep every right you have under consumer law in{' '}
        <strong>{LEGAL.jurisdiction}</strong> or where you live, including the right to approach an
        alternative dispute resolution body or your local consumer authority.
      </p>

      <h2 id="changes">19. Changes to this policy</h2>
      <p>
        We may update this policy. <strong>The version that applies to a purchase is the one
        published when you made it</strong>, which is why section 1 carries an effective date.
        Material changes are emailed to active subscribers at least 30 days in advance.
      </p>

      <h2 id="contact">20. Contact</h2>
      <p>
        {LEGAL.legalName}
        <br />
        {LEGAL.address}
        <br />
        {LEGAL.supportContact}
      </p>
    </LegalPage>
  )
}
