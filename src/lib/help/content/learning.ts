import type { HelpCategory } from '@/lib/help/types'

export const LEARNING: HelpCategory = {
  slug: 'courses-shop-and-programs',
  title: 'Courses, shop and programs',
  description: 'Enrolling in courses, certificates, the shop, your cart and downloads, programs and the blog.',
  icon: 'GraduationCap',
  articles: [
    {
      slug: 'enrol-in-a-course',
      title: 'Find and enrol in a course',
      summary: 'Browse self-paced Christian marriage courses from vetted coaches and enrol free or by card.',
      audience: ['everyone'],
      keywords: ['course', 'class', 'enroll', 'enrol', 'learn', 'lesson'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Browse [Courses](/learn), or press **Explore courses** in **My Courses** in your dashboard.',
            'Open a course to read its outline, the coach, reviews and price.',
            'Press enrol. A free course opens straight away; a paid course goes to the secure checkout.',
            'After paying you will see **Confirming your payment...** for a few seconds. You can leave the page; the course will be waiting in **My Courses**.',
          ],
        },
        {
          type: 'p',
          text: 'If you cancel at checkout you will see **Checkout was cancelled. You have not been charged.**',
        },
      ],
      related: ['courses-shop-and-programs/take-a-course'],
    },
    {
      slug: 'take-a-course',
      title: 'Take a course and earn a certificate',
      summary: 'Work through lessons, quizzes, reflections and homework, then submit for a certificate.',
      audience: ['member'],
      keywords: ['lesson', 'quiz', 'homework', 'certificate', 'complete course', 'progress'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open [My Courses](/client/dashboard/courses) and choose a course. It opens where you left off.',
            'Work through each lesson in order. Activities include reading, video, quizzes, reflections and homework.',
            'Your progress saves as you go.',
            'When you finish, submit the course. It is scored and a named reviewer at MyVow checks it.',
            'Once approved, your certificate is issued. It carries a unique verification link anyone (for example your pastor) can use to confirm it is genuine.',
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'A certificate only shows your name, the course title and the dates. Your answers are never shown to the person verifying it.',
        },
      ],
      related: ['courses-shop-and-programs/enrol-in-a-course'],
    },
    {
      slug: 'shop',
      title: 'Shop: buy resources and find your downloads',
      summary: 'Buy books, studies and digital resources from coaches and ministries, and find your downloads.',
      audience: ['everyone'],
      keywords: ['shop', 'buy', 'cart', 'checkout', 'download', 'digital product', 'physical order', 'gift'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Browse the [Shop](/shop), or **Shop** in your dashboard. **Featured** items are at the top.',
            'Open a product to see its gallery, details and reviews.',
            'Press add to cart. You will see **Added to cart**. Use **Continue Shopping** to keep browsing.',
            'Open your [cart](/shop/cart), check the **Order Summary**, and press **Proceed to Checkout**.',
            'Pay on the secure Stripe checkout. You return to an order confirmation page.',
          ],
        },
        { type: 'h', text: 'Downloads and order status' },
        {
          type: 'p',
          text: 'In your dashboard **Settings**, the purchases section lists downloads for digital products and where your physical orders are (for example **Being prepared**). Digital purchases become final 7 hours after purchase.',
        },
        {
          type: 'p',
          text: 'You can also use **Pay for your friend** to buy something for someone else.',
        },
      ],
      related: ['orders-and-payments/refunds', 'for-coaches/sell-in-the-shop'],
    },
    {
      slug: 'programs',
      title: 'Programs and ministries',
      summary: 'Discover ministries and outreach programs run by the community, or promote your own.',
      audience: ['everyone'],
      keywords: ['program', 'ministry', 'outreach', 'promote'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open [Programs](/programs), or **Programs** in your dashboard.',
            'Browse **Featured** programs and the full list, and open one to learn how to take part.',
            'To list your own, press **Promote my program** and follow the steps. Promotions are reviewed by an admin before they appear.',
          ],
        },
      ],
      related: ['courses-shop-and-programs/blog'],
    },
    {
      slug: 'blog',
      title: 'Read the blog',
      summary: 'Articles answering common questions about Christian marriage, counselling and restoration.',
      audience: ['everyone'],
      keywords: ['blog', 'articles', 'reading'],
      blocks: [
        {
          type: 'p',
          text: 'Read the [Blog](/blog) on the website or under **Blog** in your dashboard. Coaches, ambassadors and staff can write posts too; see [Write blog posts and host events](/help/for-coaches/events-and-blog).',
        },
        {
          type: 'p',
          text: 'Want the newest articles by email? Subscribe to the newsletter from the website footer and confirm by email.',
        },
      ],
    },
  ],
}
