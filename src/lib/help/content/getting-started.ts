import type { HelpCategory } from '@/lib/help/types'
import { PLAN_PRICE_MONTHLY } from '@/lib/pricing'
import { PLAN_MESSAGE_CAP } from '@/lib/chatrestore/caps'

/** Prices and allowances come from their one source, never typed out here. */
const STANDER_PRICE = PLAN_PRICE_MONTHLY.STANDER.replace('/mo', ' a month')
const MIRACLE_PRICE = PLAN_PRICE_MONTHLY.MIRACLE.replace('/mo', ' a month')

export const GETTING_STARTED: HelpCategory = {
  slug: 'getting-started',
  title: 'Getting started',
  description: 'What MyVow is, creating your account, signing in and finding your way around.',
  icon: 'Compass',
  articles: [
    {
      slug: 'what-is-myvow',
      title: 'What is MyVow?',
      summary:
        'A scripture-anchored platform for Christian marriage restoration: an AI companion, a private journal, safe community rooms, courses and vetted coaches.',
      audience: ['everyone'],
      keywords: ['about', 'overview', 'features', 'introduction'],
      blocks: [
        {
          type: 'p',
          text: 'MyVow helps people who are standing for their marriage. It brings together the tools you need between counselling sessions and the people who can walk with you, all grounded in Scripture.',
        },
        { type: 'h', text: 'What you can do on MyVow' },
        {
          type: 'table',
          head: ['Feature', 'What it is for'],
          rows: [
            ['ChatRestore', 'An AI companion that offers Bible-grounded support at any hour, and hands you to a human when you need one. It is not a therapist.'],
            ['Journal', 'A private journal, a marriage timeline and a weekly progress check-in.'],
            ['Community', 'Moderated safe rooms where you can post anonymously, plus groups, prayer circles and friends.'],
            ['Coaching', 'Vetted Christian coaches and counsellors you can message, book and pay safely through MyVow.'],
            ['Courses and programs', 'Self-paced courses from coaches, with certificates, and guided programs.'],
            ['Shop and events', 'Resources from coaches and ministries, and workshops, retreats and live sessions.'],
            ['For churches', 'A dashboard for a church to bring its members onto MyVow and index its own sermons.'],
          ],
        },
        {
          type: 'note',
          tone: 'safety',
          text: 'MyVow is not a crisis service. If you are in danger, call 911. For the Suicide and Crisis Lifeline call or text 988. The National Domestic Violence Hotline is 1-800-799-7233.',
        },
        {
          type: 'p',
          text: 'Ready to begin? Read [Create your account](/help/getting-started/create-an-account) next.',
        },
      ],
      related: ['getting-started/create-an-account', 'getting-started/plans-and-pricing', 'chatrestore/what-is-chatrestore'],
    },
    {
      slug: 'create-an-account',
      title: 'Create your account',
      summary: 'Sign up with your name, email and a password, then confirm your email address.',
      audience: ['everyone'],
      keywords: ['sign up', 'register', 'join', 'new account'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Go to [Sign up](/register), or press **Sign Up** at the top of any page.',
            'Enter your **First name**, **Last name** and **Email address**.',
            'Choose a **Password** of at least 8 characters and type it again in **Confirm password**.',
            'Complete the short captcha. It runs in your browser and checks that you are a person; it does not ask you to pick pictures.',
            'Press **Create your account**.',
            'Open the email we send you and press the confirmation link. Your address must be confirmed before you can use most of MyVow.',
          ],
        },
        {
          type: 'note',
          tone: 'tip',
          text: 'No email? Check your spam or promotions folder, then see [I did not get my confirmation email](/help/account-and-security/confirm-your-email).',
        },
        { type: 'h', text: 'What happens next' },
        {
          type: 'p',
          text: 'Your new account starts on the Free plan, with full access to the community, the journal, the shop, events and a daily ChatRestore allowance. You can [upgrade at any time](/help/getting-started/plans-and-pricing).',
        },
      ],
      related: ['getting-started/sign-in', 'account-and-security/confirm-your-email'],
    },
    {
      slug: 'sign-in',
      title: 'Sign in and verification codes',
      summary: 'How signing in works, the one-time code we email you, and remembering a trusted device.',
      audience: ['everyone'],
      keywords: ['log in', 'login', 'code', '2fa', 'two factor', 'remember device', 'trusted device'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Press **Log In** at the top of the page, or go straight to the [member sign-in page](/auth/c/login).',
            'Enter your **Email address** and **Password**, complete the captcha, and continue.',
            'We email you a **Verification code**. Type it in and press **Confirm and continue**.',
            'If you are on your own device, tick **Remember this device** so you are not asked for a code every time on it.',
          ],
        },
        { type: 'h', text: 'About the code' },
        {
          type: 'list',
          items: [
            'A code lasts 5 minutes. If it expires, request a new one on the same screen.',
            'Only the newest code works. If you asked for two, use the most recent email.',
            'After too many wrong tries the code is cancelled; sign in again to get a fresh one.',
            'Never share your code. MyVow staff will never ask you for it.',
          ],
        },
        {
          type: 'note',
          tone: 'warning',
          text: 'Do not tick Remember this device on a shared or monitored computer or phone.',
        },
        {
          type: 'p',
          text: 'Each part of MyVow has its own sign-in page, but they all use the same account. See [Your dashboards](/help/getting-started/your-dashboards).',
        },
      ],
      related: ['account-and-security/reset-your-password', 'getting-started/your-dashboards'],
    },
    {
      slug: 'your-dashboards',
      title: 'Your dashboards',
      summary: 'MyVow has a dashboard for each role. Here is which one is yours and where to sign in.',
      audience: ['everyone'],
      keywords: ['portal', 'member', 'coach', 'ambassador', 'staff', 'admin', 'role switcher'],
      blocks: [
        {
          type: 'p',
          text: 'One MyVow account can hold more than one role. Each role has its own dashboard with the tools for that job.',
        },
        {
          type: 'table',
          head: ['Dashboard', 'Who it is for, and where to sign in'],
          rows: [
            ['Member', 'Everyone. ChatRestore, journal, courses, coaches, community, shop. Sign in at [/auth/c/login](/auth/c/login).'],
            ['Coach', 'Approved coaches and counsellors. Schedule, services, courses, earnings. Sign in at [/auth/o/login](/auth/o/login).'],
            ['Ambassador', 'Volunteers and partners who host events, write and refer. Sign in at [/auth/a/login](/auth/a/login).'],
            ['Staff', 'The MyVow team: support queue and the pastoral review queue. Sign in at [/auth/s/login](/auth/s/login).'],
            ['Church', 'Church administrators: members, sermons and billing.'],
            ['Admin', 'Platform administrators. Sign in at [/auth/d/login](/auth/d/login).'],
          ],
        },
        { type: 'h', text: 'Moving around a dashboard' },
        {
          type: 'list',
          items: [
            'The menu on the left (or behind the menu button on a phone) lists every section of that dashboard.',
            'The bell opens your notifications. The gear opens your settings.',
            'If your account has more than one role, use the role switcher at the top of the menu to jump between dashboards.',
            'Every member dashboard has a **Support** item at the bottom of the menu.',
          ],
        },
      ],
      related: ['getting-started/sign-in', 'account-and-security/account-settings'],
    },
    {
      slug: 'plans-and-pricing',
      title: 'Plans and pricing',
      summary: 'Free, Covenant Stander and Miracle Mirror: what each plan includes.',
      audience: ['member'],
      keywords: ['price', 'cost', 'subscription', 'free', 'stander', 'miracle', 'tier', 'premium'],
      blocks: [
        {
          type: 'table',
          head: ['Plan', 'What you get'],
          rows: [
            ['Free ($0)', `Community safe rooms, the anonymous question box, daily check-ins and mood tracking, the journal, shop, blog, events, friends and testimonials, ${PLAN_MESSAGE_CAP.FREE} ChatRestore messages in any 3 hours, ticket, email and AI-assistant support.`],
            [`Covenant Stander (${STANDER_PRICE})`, `Everything in Free, plus the full Learning Path with quizzes and homework, ${PLAN_MESSAGE_CAP.STANDER} ChatRestore messages in any 3 hours, leading a community group, AI writing tools, and live chat with the support team.`],
            [`Miracle Mirror (${MIRACLE_PRICE})`, 'Everything in Covenant Stander, plus no ChatRestore message cap, custom AI prayer and fasting plans, couples-linked progress, prayer circles, retreats and priority support.'],
          ],
        },
        {
          type: 'note',
          tone: 'safety',
          text: 'Crisis support is never limited. On every plan, including Free, ChatRestore will always respond to a crisis and show you emergency help, whatever your message count.',
        },
        {
          type: 'p',
          text: 'Approved coaches receive Miracle Mirror features as part of their coach membership. A referral reward can also give you a free month of Covenant Stander; see [Friends and invitations](/help/community/friends).',
        },
      ],
      related: ['getting-started/upgrade-or-cancel', 'chatrestore/message-limits'],
    },
    {
      slug: 'upgrade-or-cancel',
      title: 'Upgrade, change or cancel your plan',
      summary: 'Upgrade from your dashboard with a card through Stripe, and cancel whenever you like.',
      audience: ['member'],
      keywords: ['upgrade', 'downgrade', 'cancel subscription', 'billing', 'card', 'stripe', 'payment failed'],
      blocks: [
        { type: 'h', text: 'Upgrade' },
        {
          type: 'steps',
          items: [
            'Open your dashboard and choose **Upgrade** in the menu, or go to [the Upgrade page](/client/dashboard/upgrade).',
            'Pick **Covenant Stander** or **Miracle Mirror** and press **Upgrade**.',
            'Pay on the secure Stripe checkout page. MyVow never sees your full card number.',
            'You return to MyVow and the new features unlock straight away.',
          ],
        },
        { type: 'h', text: 'Cancel' },
        {
          type: 'p',
          text: 'Open the ChatRestore workspace (chatrestore.myvow.online/app), choose **Settings**, and cancel your plan there. Your plan stays active until the end of the period you have already paid for, then returns to Free. Nothing you wrote is deleted. If you cannot find the option, [contact support](/help/contact) and we will cancel it for you.',
        },
        { type: 'h', text: 'If a payment fails' },
        {
          type: 'p',
          text: 'You keep your paid features for a short grace period while Stripe retries the card. Update your card from the checkout link in the email Stripe sends, or [contact us](/help/contact).',
        },
      ],
      related: ['getting-started/plans-and-pricing', 'orders-and-payments/refunds'],
    },
    {
      slug: 'if-you-are-in-crisis',
      title: 'If you are in crisis or in danger',
      summary: 'Who to call right now, and how MyVow responds when a conversation shows someone is at risk.',
      audience: ['everyone'],
      keywords: ['emergency', 'suicide', 'abuse', 'domestic violence', 'danger', 'hotline', 'help now', '911', '988'],
      blocks: [
        {
          type: 'note',
          tone: 'safety',
          text: 'If you are in immediate danger, call 911. Call or text 988 for the Suicide and Crisis Lifeline, 24 hours a day. The National Domestic Violence Hotline is 1-800-799-7233, free and confidential, 24 hours a day.',
        },
        {
          type: 'p',
          text: 'MyVow is not an emergency service and nobody monitors our support inbox overnight. Please do not wait for a reply from support if you or someone else is at risk.',
        },
        { type: 'h', text: 'What ChatRestore does in a crisis' },
        {
          type: 'list',
          items: [
            'If a message suggests you are at risk, ChatRestore stops the conversation and shows an emergency screen with these numbers. The screen does not go away by typing more.',
            'A trained person can be asked to review your conversation. See [Request a human](/help/chatrestore/request-a-human).',
            'Crisis help is never limited by your plan or your message count.',
          ],
        },
        { type: 'h', text: 'If someone may see your screen' },
        {
          type: 'p',
          text: 'ChatRestore has a quick exit that instantly replaces the chat with an ordinary-looking daily readings page. See [Quick exit](/help/chatrestore/quick-exit).',
        },
      ],
      related: ['chatrestore/quick-exit', 'chatrestore/request-a-human'],
    },
  ],
}
