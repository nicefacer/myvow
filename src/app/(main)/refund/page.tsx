import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'
import { LEGAL } from '@/lib/legal'

export const metadata: Metadata = {
  title: 'Refund Policy · MyVow',
  description:
    'When you can get your money back from MyVow — subscriptions, the 14-day cooling-off period, coaching sessions and shop orders.',
}

export default function RefundPolicyPage() {
  return (
    <LegalPage
      title="Refund Policy"
      subtitle="MyVow is a paid service. This page sets out exactly when you are entitled to a refund, when we will give one anyway, and how to ask."
    >
      <h2 id="scope">1. Scope</h2>
      <p>
        This policy covers everything you can pay for on {LEGAL.product}: subscription plans, day
        passes, coaching sessions, and shop orders. It forms part of our{' '}
        <Link href="/terms">Terms &amp; Conditions</Link>.
      </p>
      <p>
        <strong>Your statutory rights come first.</strong> Nothing here reduces any right you have
        under consumer law in your country. Where this policy and that law differ, the law wins.
      </p>

      <h2 id="cooling-off">2. The 14-day cooling-off period</h2>
      <p>
        If you are a consumer in the UK, the EEA, or another jurisdiction with an equivalent right,
        you may cancel a new subscription within <strong>14 days</strong> of purchase for a full
        refund.
      </p>
      <p>
        One important exception: digital services begin immediately, and by starting a conversation
        with ChatRestore you ask us to begin supplying the service during the cooling-off period. If
        you then cancel within the 14 days, we refund the amount you paid <em>less</em> a
        proportionate deduction for the days you had access. If you have not used the service at
        all, the refund is full.
      </p>

      <h2 id="subscriptions">3. Subscription plans</h2>
      <h3>3.1 Monthly plans</h3>
      <ul>
        <li>
          Cancel any time from your settings page. Cancellation stops the next renewal; your access
          continues until the end of the period you already paid for.
        </li>
        <li>
          We do not routinely refund part-months after the cooling-off period, because you keep full
          access for the rest of the period.
        </li>
        <li>
          <strong>Accidental renewal.</strong> If you tell us within <strong>7 days</strong> of a
          renewal charge that you meant to cancel, and you have not meaningfully used the service in
          that period, we will refund it in full. We will not argue about it.
        </li>
      </ul>

      <h3>3.2 Annual plans</h3>
      <p>
        Cancel within 14 days for a refund as described in section 2. After that, cancel any time
        and we will refund the unused whole months on a pro-rata basis, less any discount you
        received for paying annually.
      </p>

      <h3>3.3 Day passes</h3>
      <p>
        A 7-day pass is consumed on first use and is non-refundable once a conversation has started,
        unless the service failed (section 5). An unused pass is fully refundable within 14 days.
      </p>

      <h2 id="coaching">4. Coaching sessions</h2>
      <ul>
        <li>
          <strong>Cancelled more than 24 hours ahead</strong> — full refund, or reschedule at no
          cost.
        </li>
        <li>
          <strong>Cancelled within 24 hours</strong> — at the coach&apos;s discretion. Many will
          reschedule; a late cancellation fee of up to 50% may apply.
        </li>
        <li>
          <strong>Missed without notice</strong> — generally non-refundable.
        </li>
        <li>
          <strong>Cancelled by the coach</strong>, or the coach does not attend — full refund, or a
          rescheduled session at no cost, whichever you prefer.
        </li>
      </ul>
      <p>
        Coaches are independent practitioners. Where a session was not delivered as described, raise
        it with us at <strong>{LEGAL.supportContact}</strong> and we will mediate and, where
        appropriate, refund from our side.
      </p>

      <h2 id="service-failure">5. When the service fails</h2>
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

      <h2 id="shop">6. Shop orders</h2>
      <ul>
        <li>
          <strong>Physical goods</strong> — return within 30 days in resalable condition for a full
          refund of the item price. Return postage is yours unless the item was faulty or wrongly
          sent.
        </li>
        <li>
          <strong>Faulty or incorrect goods</strong> — full refund including postage both ways, or a
          replacement.
        </li>
        <li>
          <strong>Digital downloads</strong> — refundable within 14 days provided the file has not
          been downloaded. Once downloaded, refunds are at our discretion and are granted where the
          file is faulty or misdescribed.
        </li>
      </ul>

      <h2 id="not-refundable">7. What we generally will not refund</h2>
      <ul>
        <li>Periods where you had full access and simply did not use the service.</li>
        <li>
          Accounts terminated for a serious breach of the{' '}
          <Link href="/terms">Terms &amp; Conditions</Link>.
        </li>
        <li>
          Dissatisfaction with the substance of ChatRestore&apos;s guidance, where the service worked as
          described. It is a support tool, not a guaranteed outcome.
        </li>
        <li>Charges older than 12 months, except where the law requires otherwise.</li>
      </ul>
      <p>
        Even here, if your situation is genuinely difficult, write to us. We would rather hear from
        you than have you feel trapped by a subscription.
      </p>

      <h2 id="how-to-request">8. How to request a refund</h2>
      <ol>
        <li>
          Email <strong>{LEGAL.supportContact}</strong> from the address on your account.
        </li>
        <li>
          Include the transaction date, the amount, and a sentence about what went wrong. A receipt
          number helps but is not required.
        </li>
        <li>
          We acknowledge within <strong>2 business days</strong> and decide within{' '}
          <strong>10 business days</strong>.
        </li>
        <li>
          Approved refunds go back to the original payment method within{' '}
          <strong>5–10 business days</strong>, depending on your bank.
        </li>
      </ol>
      <p>
        You do not have to explain anything personal to get a refund. &ldquo;I want to cancel and be
        refunded&rdquo; is enough.
      </p>

      <h2 id="hardship">8a. Financial hardship</h2>
      <p>
        We would rather you stayed than left because of money. If the subscription has become
        unaffordable, write to <strong>{LEGAL.supportContact}</strong> and ask about hardship
        support. Depending on circumstances we can pause billing, apply a reduced rate, or move you
        to the free tier with your history intact. You do not need to document your situation to
        ask.
      </p>

      <h2 id="method-and-currency">8b. How refunds are returned</h2>
      <ul>
        <li>
          Refunds go back to the original payment method. We cannot redirect them to a different
          card or account.
        </li>
        <li>
          Refunds are issued in the currency you were charged in. Where your bank converted the
          payment, the amount you receive may differ slightly because exchange rates moved — that
          difference is your bank&apos;s, not a deduction by us.
        </li>
        <li>
          Where the original payment method has expired or closed, contact your bank first; if they
          cannot accept the return, write to us and we will agree an alternative.
        </li>
        <li>We do not charge a processing fee on refunds.</li>
      </ul>

      <h2 id="partial">8c. Partial refunds and pro-rata calculation</h2>
      <p>
        Where this policy provides a pro-rata refund, we calculate it as: amount paid, divided by the
        number of days in the billing period, multiplied by the number of whole days remaining after
        the cancellation date. Any discount you received for prepaying is deducted first. We round
        in your favour to the nearest whole unit of currency.
      </p>

      <h2 id="deceased">8d. Bereavement and incapacity</h2>
      <p>
        If an account holder has died or lost capacity, an executor or authorised representative may
        contact <strong>{LEGAL.supportContact}</strong>. We will cancel the subscription, refund the
        unused portion in full regardless of the periods above, and explain the options for the
        account&apos;s data. We will ask for reasonable proof of authority, and nothing more.
      </p>

      <h2 id="timeline">8e. Refund timeline at a glance</h2>
      <table>
        <thead>
          <tr>
            <th>Situation</th>
            <th>Outcome</th>
            <th>Window</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>New subscription, unused</td>
            <td>Full refund</td>
            <td>14 days</td>
          </tr>
          <tr>
            <td>New subscription, partly used</td>
            <td>Refund less days used</td>
            <td>14 days</td>
          </tr>
          <tr>
            <td>Accidental renewal, unused</td>
            <td>Full refund</td>
            <td>7 days of the charge</td>
          </tr>
          <tr>
            <td>Annual plan, after 14 days</td>
            <td>Pro-rata for unused whole months</td>
            <td>Any time</td>
          </tr>
          <tr>
            <td>Duplicate or erroneous charge</td>
            <td>Full refund</td>
            <td>Any time</td>
          </tr>
          <tr>
            <td>Prolonged outage</td>
            <td>Full or pro-rata refund</td>
            <td>Any time</td>
          </tr>
          <tr>
            <td>Coach cancelled or no-showed</td>
            <td>Full refund or free reschedule</td>
            <td>Any time</td>
          </tr>
          <tr>
            <td>Physical goods, resalable</td>
            <td>Full refund of item price</td>
            <td>30 days</td>
          </tr>
        </tbody>
      </table>

      <h2 id="chargebacks">9. Chargebacks</h2>
      <p>
        Please contact us before raising a chargeback with your bank — it is faster, and a chargeback
        may suspend your account while the dispute is investigated. If you have already raised one,
        tell us and we will work with your bank to resolve it.
      </p>

      <h2 id="disputes">10. If you disagree with our decision</h2>
      <p>
        Reply to the decision email and ask for it to be reviewed by a manager. If you remain
        unsatisfied, you keep every right you have under consumer law in{' '}
        <strong>{LEGAL.jurisdiction}</strong> or your country of residence, including the right to
        approach an alternative dispute resolution body or your local consumer authority.
      </p>

      <h2 id="changes">11. Changes to this policy</h2>
      <p>
        We may update this policy. The version that applies to a purchase is the one published when
        you made it. Material changes will be emailed to active subscribers at least 30 days in
        advance.
      </p>

      <h2 id="contact">12. Contact</h2>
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
