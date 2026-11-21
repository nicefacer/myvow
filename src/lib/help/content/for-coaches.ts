import type { HelpCategory } from '@/lib/help/types'
import { digitalClearingDays, serviceClearingDays } from '@/lib/money/clearing'

const days = (n: number) => (n === 0 ? 'the same day' : `${n} day${n === 1 ? '' : 's'} after they are credited`)

export const FOR_COACHES: HelpCategory = {
  slug: 'for-coaches',
  title: 'For coaches and counsellors',
  description: 'Applying, your storefront, services, schedule, bookings, courses, forum, earnings, payouts and claims.',
  icon: 'Briefcase',
  articles: [
    {
      slug: 'apply-to-be-a-coach',
      title: 'Apply to become a MyVow coach',
      summary: 'Submit your professional profile; once an admin approves it you get the coach dashboard.',
      audience: ['everyone'],
      keywords: ['become a coach', 'apply', 'counsellor application', 'join as coach', 'provider'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Go to [the coach application](/coach/apply) (on coach.myvow.online it is /apply). Sign in or create a MyVow account first.',
            'Choose your designation, and select at least one area of specialised practice.',
            'Write your **Professional profile** (at least 80 characters) and the other required answers.',
            'Confirm you have a private, soundproof and secure office for sessions.',
            'Accept the escrow routing and fee terms: client payments are held by MyVow and released to you after delivery, less the platform fee.',
            'Complete the captcha and submit. You will see **Application received**.',
          ],
        },
        {
          type: 'p',
          text: 'An admin reviews every application. When you are approved you receive an email, your account gains the coach role, and you sign in to the coach dashboard at [/auth/o/login](/auth/o/login).',
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Approved coaches get Miracle Mirror features, including unlimited ChatRestore, as part of the coach membership.',
        },
      ],
      related: ['for-coaches/set-up-your-storefront'],
    },
    {
      slug: 'set-up-your-storefront',
      title: 'Set up your storefront',
      summary: 'Your public coach page: profile, services, session cards, credentials, testimonials and work.',
      audience: ['coach'],
      keywords: ['storefront', 'profile', 'store', 'credentials', 'brand', 'public page'],
      blocks: [
        {
          type: 'steps',
          items: [
            'In the coach dashboard open **Settings** and choose your store ([Set your store](/coach/provider-dashboard/settings/store)).',
            'Fill in **Your storefront**: display name, location, photo and about you. Watch the **Live preview**.',
            'Arrange the **Sections**. A section stays hidden until it has content: Services appear once you add a product; **Session cards** once you add one; **Education and certifications** once a credential is published; testimonials once a client leaves one.',
            'Add your credentials. Clinical licences are verified before they are shown.',
            'Save. If you see **Unsaved changes -- save before publishing**, save first, then publish.',
          ],
        },
      ],
      related: ['for-coaches/create-a-service', 'for-coaches/schedule-and-availability'],
    },
    {
      slug: 'create-a-service',
      title: 'Create a service with packages',
      summary: 'Use the step-by-step service wizard to describe what you sell, set packages and prices, and publish.',
      audience: ['coach'],
      keywords: ['service', 'product', 'package', 'pricing', 'my services', 'wizard', 'extras', 'coupon'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **My Services** and press new ([create a service](/coach/provider-dashboard/pricing/new)).',
            '**What are you selling?** Choose the **Category** and **Subcategory**.',
            '**Describe your service**: a **Short tagline**, a **Description** and the benefits (each line becomes a ticked benefit on the page).',
            '**Packages**: for each, set the **Package name**, **Price**, **No. of sessions**, **Session length (min)**, **Delivery time (days)** and **Delivery method**.',
            '**Extras (optional upsells)**: add-ons a customer can choose at checkout.',
            '**Discount (optional)**: a **Discount %**, an original "was" price, a **Coupon code** and when the discount ends.',
            'Add an **FAQ (optional)**, then media for the **Gallery** (save the earlier steps first).',
            'Set availability (**Available from**, **Available until**, days, **Timezone**, **Language**) and the **SEO meta title** and description.',
            'Save and publish. The service appears on your storefront.',
          ],
        },
        {
          type: 'p',
          text: 'Edit any service later from **My Services**. Discount codes you created are listed there too.',
        },
      ],
      related: ['for-coaches/messages-and-offers', 'for-coaches/boost'],
    },
    {
      slug: 'schedule-and-availability',
      title: 'Your schedule, availability and appointments',
      summary: 'Set weekly hours and time off, answer booking requests and create appointments.',
      audience: ['coach'],
      keywords: ['schedule', 'calendar', 'availability', 'time off', 'appointment', 'booking request'],
      blocks: [
        { type: 'h', text: 'Set your availability' },
        {
          type: 'steps',
          items: [
            'Open [My Schedule](/coach/provider-dashboard/schedule).',
            'For each day, add the windows you are available. Each window must end after it starts.',
            'Press **Save availability**.',
            'Add time off with a start and end; clients cannot book during it.',
          ],
        },
        { type: 'h', text: 'Answer booking requests' },
        {
          type: 'p',
          text: 'Requests from clients appear in the booking requests panel. Accept one and the client is sent a payment link (**Payment link sent.**). Decline if you cannot take it.',
        },
        { type: 'h', text: 'Create an appointment yourself' },
        {
          type: 'steps',
          items: [
            'Press **New appointment**.',
            'Give it a title and a start time, pick the client (or **Coach-only (no client)** for your own blocks) and a colour.',
            'Press **Create appointment**. Open it later to edit it.',
          ],
        },
      ],
      related: ['for-coaches/bookings-and-delivery'],
    },
    {
      slug: 'bookings-and-delivery',
      title: 'Bookings, delivering work and getting paid for it',
      summary: 'Follow each paid booking from start to delivery and release.',
      audience: ['coach'],
      keywords: ['bookings', 'orders', 'deliver', 'mark delivered', 'in progress'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open [My Bookings](/coach/provider-dashboard/bookings). New ones show **Paid and waiting for you to start.**',
            'Do the work or hold the sessions.',
            'Press **Mark delivered**. The client has 72 hours to accept, send it back for changes, or raise a claim.',
            'If they send it back, it shows **Sent back by the client for changes**. Address it and deliver again.',
            'Accepted work shows **Accepted. Paid out after the refund hold.** and moves to your wallet.',
          ],
        },
        {
          type: 'p',
          text: 'The same page shows your storefront analytics (impressions, visits, clicks) and your ranking, with suggestions you can ask for when you are ready.',
        },
      ],
      related: ['for-coaches/earnings-and-payouts', 'orders-and-payments/raise-a-claim'],
    },
    {
      slug: 'messages-and-offers',
      title: 'Message clients and send custom offers',
      summary: 'Answer enquiries and send a tailored offer the client can pay for in one step.',
      audience: ['coach'],
      keywords: ['messages', 'inbox', 'offer', 'quote', 'custom price'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open [Messages](/coach/provider-dashboard/messages) and choose a conversation.',
            'Reply with text, attachments or a voice note. Your response time is shown on your profile.',
            'To quote, choose **Send an offer**: pick a **Package** or **One of my products**, set the **Price (USD)**, **Duration**, **Delivered within (days)**, **Open for (days)** and an optional note.',
            'Send it. The client accepts it from the conversation and pays.',
          ],
        },
        {
          type: 'note',
          tone: 'warning',
          text: 'Sharing personal contact details or taking payment off MyVow is against the Usage Policy and removes the protection escrow gives you both.',
        },
      ],
      related: ['for-coaches/bookings-and-delivery'],
    },
    {
      slug: 'build-a-course',
      title: 'Build and publish a course',
      summary: 'Plan a course with the AI course wizard, build lessons and activities, and submit it for review.',
      audience: ['coach'],
      keywords: ['course builder', 'create course', 'lesson', 'quiz', 'publish', 'ai wizard', 'students'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open [My Courses](/coach/provider-dashboard/courses) and create a course.',
            'Optionally use the AI course wizard: describe the course, press **Plan the course**, review the outline, then start the build.',
            'Edit the outline: add lessons and activities (reading, video, quiz, reflection, homework, printable exercises). The editor saves as you go.',
            'Fill in the course details and finish the readiness checklist.',
            'Press **Submit for review**. A MyVow reviewer checks it and approves it or sends it back with notes.',
            'Once approved it is listed on [Courses](/learn). Use preview to see what students see, and **Students** to follow their progress.',
          ],
        },
        {
          type: 'p',
          text: 'Editing a published course creates a new draft; students keep the published version until the new one is approved. You can take a course off the marketplace or archive it; enrolled students keep access.',
        },
      ],
      related: ['courses-shop-and-programs/take-a-course'],
    },
    {
      slug: 'your-forum',
      title: 'Run your own branded forum',
      summary: 'A community space for your clients and students, with your brand colours.',
      audience: ['coach'],
      keywords: ['forum', 'community', 'brand', 'students'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Set up your storefront first; the forum uses it.',
            'Open [My Forum](/coach/provider-dashboard/community).',
            'In settings, choose your **Brand color** and how members take part. Save.',
            'Post discussions and moderate replies. Members find it under **Coach Forums**.',
          ],
        },
      ],
      related: ['community/coach-forums'],
    },
    {
      slug: 'earnings-and-payouts',
      title: 'Earnings, wallet and payouts',
      summary: 'See what you earned, when it clears, and withdraw to your bank through Stripe.',
      audience: ['coach', 'ambassador', 'staff'],
      keywords: ['earnings', 'wallet', 'payout', 'withdraw', 'stripe connect', 'bank', 'balance', 'fees'],
      blocks: [
        { type: 'h', text: 'Set up payouts (once)' },
        {
          type: 'steps',
          items: [
            'Open **Earnings** ([Earnings and Wallet](/coach/provider-dashboard/earnings)).',
            'Press **Finish payout setup** and complete Stripe\'s identity and bank details.',
            'If you see **Stripe is still checking your payout details**, wait for Stripe to finish.',
          ],
        },
        { type: 'h', text: 'Withdraw' },
        {
          type: 'list',
          items: [
            `Service, session and course earnings clear ${days(serviceClearingDays())}. Digital shop sales clear ${days(digitalClearingDays())}.`,
            'Request a withdrawal of your cleared balance. A named MyVow administrator approves it.',
            'Approved withdrawals are paid in the weekly payout run on Friday, in the order they were requested.',
            'Refunds are settled before payouts, so a refund can reduce what you can withdraw. **Your next earnings repay this first** means a refund was larger than your balance.',
          ],
        },
        {
          type: 'p',
          text: 'The transaction table shows every movement: **Money in**, **Money out**, **On hold** and **MyVow adjustments**. Filter by type to find one.',
        },
      ],
      related: ['for-coaches/bookings-and-delivery', 'orders-and-payments/raise-a-claim'],
    },
    {
      slug: 'boost',
      title: 'Boost your storefront',
      summary: 'Pay for a featured placement to reach more clients.',
      audience: ['coach'],
      keywords: ['boost', 'promote', 'featured', 'advertise', 'placement'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Find **Boost your storefront** in your coach dashboard.',
            'Press **Ask for a boost** and add anything the reviewer should know.',
            'When it is approved, choose a placement and pay at checkout. Your storefront is featured for the period you bought.',
          ],
        },
      ],
      related: ['for-coaches/set-up-your-storefront'],
    },
    {
      slug: 'sell-in-the-shop',
      title: 'Sell products in the shop',
      summary: 'List digital products in the MyVow shop from My Shop.',
      audience: ['coach', 'ambassador', 'staff'],
      keywords: ['sell', 'my shop', 'product listing', 'digital download', 'listing fee'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **My Shop** in your dashboard.',
            'Create a product: title, description, price, images and the file to deliver.',
            'Submit it. Products are reviewed before they appear in the [Shop](/shop).',
            'Sales are credited to your wallet; see [Earnings, wallet and payouts](/help/for-coaches/earnings-and-payouts).',
          ],
        },
      ],
      related: ['courses-shop-and-programs/shop'],
    },
    {
      slug: 'events-and-blog',
      title: 'Write blog posts and host events',
      summary: 'Publish articles and list events from your dashboard.',
      audience: ['coach', 'ambassador', 'staff'],
      keywords: ['blog post', 'write', 'host event', 'promote event'],
      blocks: [
        { type: 'h', text: 'Blog posts' },
        {
          type: 'steps',
          items: [
            'Open **Blog Posts** (coaches) or **Blog Drafts** (ambassadors).',
            'Create a post. Covenant Stander and above can use the AI writing and image tools.',
            'Submit it for review. Approved posts appear on the [Blog](/blog).',
          ],
        },
        { type: 'h', text: 'Events' },
        {
          type: 'steps',
          items: [
            'Open **Events** in your dashboard and choose **Promote my event**.',
            'Enter the title, date, time, place or online link, and price (or free).',
            'Submit. An admin approves it before it is listed on [Events](/events).',
          ],
        },
      ],
      related: ['community/events'],
    },
    {
      slug: 'trainings-and-testimonials',
      title: 'Trainings, badges and testimonials',
      summary: 'Complete MyVow provider trainings, earn badges, and collect testimonials from clients.',
      audience: ['coach'],
      keywords: ['training', 'certification', 'badge', 'testimonial', 'review'],
      blocks: [
        {
          type: 'p',
          text: '[My Trainings](/coach/provider-dashboard/training) lists the trainings available to you and **My certifications and awards**. Complete a course to earn its badge, shown on your storefront.',
        },
        {
          type: 'p',
          text: 'Testimonials come from clients after a session, not from you. On **Testimonials** you can also **Capture one live** with a client who agrees.',
        },
      ],
    },
  ],
}
