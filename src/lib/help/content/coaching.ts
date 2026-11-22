import type { HelpCategory } from '@/lib/help/types'

export const COACHING: HelpCategory = {
  slug: 'coaching',
  title: 'Coaches and counsellors',
  description: 'Finding a coach, messaging them, booking sessions, buying packages and working together.',
  icon: 'UserRound',
  articles: [
    {
      slug: 'find-a-coach',
      title: 'Find a coach or counsellor',
      summary: 'Browse vetted Christian coaches and counsellors, compare their services and read reviews.',
      audience: ['member'],
      keywords: ['coach', 'counsellor', 'counselor', 'therapist', 'pastor', 'marketplace', 'directory'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Choose **Meet your coach** in your dashboard menu, or open [Meet your coach](/client/dashboard/meet-your-coach).',
            'Browse the directory. Each card shows the coach\'s focus, credentials and starting price.',
            'Open a coach to see their storefront: about them, their **Coaching services**, testimonials and credentials.',
            'Open a service to see **About this service**, **What you will get**, **Packages**, the **Gallery**, **Frequently asked questions** and reviews.',
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Every coach on MyVow applied, was reviewed and was approved by MyVow. Clinical counsellors also have their licence checked.',
        },
        {
          type: 'p',
          text: 'Coaches you have worked with are listed under **My Coaches** in your dashboard.',
        },
      ],
      related: ['coaching/message-a-coach', 'coaching/book-a-session', 'coaching/buy-a-package'],
    },
    {
      slug: 'message-a-coach',
      title: 'Message a coach and receive an offer',
      summary: 'Ask questions before you buy. A coach can send you a custom offer in the conversation.',
      audience: ['member'],
      keywords: ['message', 'chat', 'contact coach', 'custom offer', 'quote'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open the coach\'s profile and press **Message this coach**.',
            'Write your message. You can attach images, files or a voice note.',
            'The coach replies in the same conversation. Their typical response time is shown on their profile.',
            'If the coach sends an **offer** (a price, what is included and a delivery time), review it in the conversation and accept it to go to checkout.',
          ],
        },
        {
          type: 'note',
          tone: 'warning',
          text: 'Keep payments on MyVow. Money paid outside MyVow is not protected by escrow or by a claim, and asking to pay off-platform is against the [Usage Policy](/usage-policy).',
        },
      ],
      related: ['orders-and-payments/how-payment-protection-works'],
    },
    {
      slug: 'book-a-session',
      title: 'Request and book a session',
      summary: 'Pick a time from the coach\'s availability and send a request; pay when the coach confirms.',
      audience: ['member'],
      keywords: ['book', 'appointment', 'schedule', 'session', 'calendar', 'time slot'],
      blocks: [
        {
          type: 'steps',
          items: [
            'On the coach\'s profile, press **Request a session**.',
            'Choose the service, then **Pick a time** from the open slots (shown in your time zone).',
            'Send the request. If someone takes the slot first you will see **That time was just taken**; pick another.',
            'When the coach accepts, you receive a payment link. Pay it to confirm the booking.',
            'Join the session at the booked time from your dashboard or the link in your confirmation.',
          ],
        },
        {
          type: 'p',
          text: 'Before a first session with a clinical counsellor, you read and accept their disclosure. That is a one-time step for each counsellor.',
        },
      ],
      related: ['orders-and-payments/my-orders'],
    },
    {
      slug: 'buy-a-package',
      title: 'Buy a service or package',
      summary: 'Choose a package on a coach\'s service page and pay securely by card.',
      audience: ['member'],
      keywords: ['package', 'buy', 'purchase', 'checkout', 'discount code', 'coupon'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open the service and compare its **Packages** (for example number of sessions, length and delivery time).',
            'Choose any extras you want.',
            'Press the buy button. **Opening checkout** appears and you move to the secure Stripe checkout.',
            'Enter a discount code there if the coach gave you one, then pay.',
            'You return to MyVow and the order appears in **My Orders**.',
          ],
        },
      ],
      related: ['orders-and-payments/how-payment-protection-works', 'orders-and-payments/my-orders'],
    },
  ],
}

export const ORDERS: HelpCategory = {
  slug: 'orders-and-payments',
  title: 'Orders, refunds and claims',
  description: 'How your payment is protected, confirming delivery, add-ons, refunds and raising a claim.',
  icon: 'Receipt',
  articles: [
    {
      slug: 'how-payment-protection-works',
      title: 'How your payment is protected',
      summary: 'Payments for coaching are held by MyVow until the work is delivered and you accept it.',
      audience: ['member', 'coach'],
      keywords: ['escrow', 'held payment', 'safe payment', 'protection', 'release'],
      blocks: [
        {
          type: 'steps',
          items: [
            'You pay for a service. MyVow holds the money; the coach is not paid yet.',
            'The coach does the work and marks it delivered.',
            'You have 72 hours to **Accept delivery** or **Send back for changes**, or raise a claim.',
            'If you accept, or the 72 hours pass without a claim, the payment is released to the coach.',
          ],
        },
        {
          type: 'p',
          text: 'MyVow never takes the money from either side automatically when someone goes quiet. Silence sends a disagreement to a person at MyVow; it never decides it.',
        },
      ],
      related: ['orders-and-payments/my-orders', 'orders-and-payments/raise-a-claim'],
    },
    {
      slug: 'my-orders',
      title: 'Track your orders and accept delivery',
      summary: 'See every service you bought, what it is waiting on, and accept or send back a delivery.',
      audience: ['member'],
      keywords: ['orders', 'order status', 'delivered', 'accept delivery', 'my orders', 'transactions'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Choose **My Orders** in your dashboard menu, or open [My Orders](/client/dashboard/service-orders).',
            'Each order shows its status, for example **Waiting for your coach to start** or **Delivered -- waiting for you**.',
            'When an order is delivered, review the work and press **Accept delivery**, or **Send back for changes** with a note.',
          ],
        },
        {
          type: 'p',
          text: 'Every payment, refund and credit on your account is listed in [Transactions](/client/dashboard/settings/transactions).',
        },
      ],
      related: ['orders-and-payments/add-ons', 'orders-and-payments/raise-a-claim'],
    },
    {
      slug: 'add-ons',
      title: 'Ask for more work with an add-on',
      summary: 'Need something beyond what you bought? Request an add-on and the coach names a price or does it free.',
      audience: ['member', 'coach'],
      keywords: ['add-on', 'extra', 'more work', 'additional session'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open the order in **My Orders** and find **Add-ons**.',
            'Describe what you need and send the request. It shows **Waiting for your coach to answer**.',
            'The coach either names a price (pay it from the offer in your messages) or offers to do it at no charge (accept it on the order).',
            'You can withdraw the request while it is waiting.',
          ],
        },
        {
          type: 'p',
          text: 'Coaches: open the order, read the request, then **Name a price, or offer to do it at no charge** and press **Send your answer**.',
        },
      ],
      related: ['orders-and-payments/my-orders'],
    },
    {
      slug: 'raise-a-claim',
      title: 'Raise a claim when something went wrong',
      summary: 'Settle it with the seller first; if you cannot agree, MyVow decides. Step by step.',
      audience: ['member', 'coach'],
      keywords: ['dispute', 'claim', 'complaint', 'not delivered', 'bad service', 'refund request'],
      blocks: [
        { type: 'h', text: 'Raise the claim (buyer)' },
        {
          type: 'steps',
          items: [
            'Open the order and choose to raise a claim, or go to **My Claims**.',
            'Under **The situation**, choose what happened: **It was not attended to at all**, **It was attended to, but it fell short**, or work was attempted but not what you asked for.',
            'If some work was done, choose how much to ask back within the band shown.',
            'Under **What happened?**, explain what you agreed and what you got. Be specific; the seller answers this, and MyVow reads it if it comes to us.',
            'Press **Raise the claim**.',
          ],
        },
        { type: 'h', text: 'What happens next' },
        {
          type: 'table',
          head: ['Step', 'What it means'],
          rows: [
            ['Seller answers (48 hours)', 'The seller accepts your figure (the claim is resolved) or makes one counter-offer.'],
            ['You decide', 'Press **Accept the offer**, or **Reject and send to MyVow**.'],
            ['With MyVow', 'If you reject, or either side stays silent past the deadline, a named person at MyVow reviews the evidence and decides.'],
            ['Withdraw', 'Only the buyer can withdraw a claim, with **Withdraw this claim**, at any point before it is resolved.'],
          ],
        },
        { type: 'h', text: 'Answering a claim (seller)' },
        {
          type: 'p',
          text: 'Open **Claims** in your coach dashboard. Under **Your answer**, explain what you delivered and where the evidence is, then accept the figure or **Offer a different figure**. You have 48 hours.',
        },
        {
          type: 'p',
          text: 'Full rules, including the refund band, are in the [Refund Policy](/refund).',
        },
      ],
      related: ['orders-and-payments/refunds', 'community/report-a-problem'],
    },
    {
      slug: 'refunds',
      title: 'Refunds: when and how you get money back',
      summary: 'Refunds follow a weekly cycle, then take 5 to 10 business days to reach your card.',
      audience: ['member'],
      keywords: ['refund', 'money back', 'when will I get my refund', 'cancel order', 'digital purchase'],
      blocks: [
        {
          type: 'list',
          items: [
            'Agreed refunds are worked during the week and sent on one day a week. The exact cutoff and send day are on the [Refund Policy](/refund).',
            'Once sent, the money takes a further 5 to 10 business days to reach your card or bank.',
            'If nothing was delivered at all, you get the price back less the transaction fee the card networks keep.',
            'Digital shop purchases become final 7 hours after purchase.',
            'Subscriptions can be cancelled any time and stay active until the end of the paid period.',
          ],
        },
        {
          type: 'p',
          text: 'To ask for a refund on a coaching service, [raise a claim](/help/orders-and-payments/raise-a-claim). For anything else, [contact support](/help/contact).',
        },
      ],
      related: ['orders-and-payments/raise-a-claim'],
    },
  ],
}
