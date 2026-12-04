import type { HelpCategory } from '@/lib/help/types'

export const ACCOUNT: HelpCategory = {
  slug: 'account-and-security',
  title: 'Account and security',
  description: 'Your profile, password, email, notifications, privacy, data export and account deletion.',
  icon: 'ShieldCheck',
  articles: [
    {
      slug: 'account-settings',
      title: 'Manage your account settings',
      summary: 'Change your profile, contact details, password and security options from Settings.',
      audience: ['member', 'coach', 'ambassador', 'staff'],
      keywords: ['profile', 'name', 'display name', 'settings', 'edit account'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Sign in and open your dashboard.',
            'Press the gear icon or choose **Settings**. Members can go straight to [Settings](/client/dashboard/settings).',
            'Use the sections on the page: **Profile**, **Contact details**, **Email status**, **Security** (password and verification codes) and **Your data**.',
            'Press the save button in the section you changed.',
          ],
        },
        {
          type: 'p',
          text: 'Your **display name** is what other members see in the community. Your legal name stays private.',
        },
        {
          type: 'p',
          text: 'Your contact (postal) address is stored sealed and is only used where a service needs it, for example shipping a physical order. You can view and change it at [Contact address](/account/contact-address).',
        },
      ],
      related: ['account-and-security/reset-your-password', 'account-and-security/notifications'],
    },
    {
      slug: 'reset-your-password',
      title: 'Change or reset your password',
      summary: 'Change or reset your password through a secure link we email you.',
      audience: ['everyone'],
      keywords: ['forgot password', 'reset', 'change password', 'locked out'],
      blocks: [
        {
          type: 'p',
          text: 'Changing and resetting a password use the same secure email flow, whether or not you remember the old one. In **Settings**, the **Password** section links straight to it.',
        },
        { type: 'h', text: 'Steps' },
        {
          type: 'steps',
          items: [
            'Go to [Reset your password](/forgot-password), or press the forgotten-password link on any sign-in page.',
            'Enter your email address and submit.',
            'Open the email titled with a reset link and press it. The link works once and expires after a short time.',
            'Choose a new password of at least 8 characters on [the reset page](/reset-password), then sign in.',
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'For your safety we show the same message whether or not an account exists for that email. A password reset also signs out every device you asked us to remember, so each will need a fresh code next time.',
        },
      ],
      related: ['getting-started/sign-in'],
    },
    {
      slug: 'confirm-your-email',
      title: 'Confirm your email address',
      summary: 'What to do if the confirmation email did not arrive or the link has expired.',
      audience: ['everyone'],
      keywords: ['verify email', 'confirmation link', 'no email', 'spam', 'resend'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Look in your spam, junk and promotions folders for an email from MyVow.',
            'Add support@myvow.online to your contacts so future emails arrive.',
            'Go to [Verify email](/verify-email) and request a new link.',
            'Press the newest link only. Older links stop working once a new one is sent.',
          ],
        },
        {
          type: 'p',
          text: 'Your **Settings** page shows **Email status** as **Verified** once it is done. Still stuck? [Contact support](/help/contact).',
        },
      ],
      related: ['getting-started/create-an-account'],
    },
    {
      slug: 'notifications',
      title: 'Notifications: in-app, email and push',
      summary: 'Choose which notifications reach you by email or push, and turn on browser push.',
      audience: ['member', 'coach', 'ambassador', 'staff'],
      keywords: ['alerts', 'bell', 'push notifications', 'email notifications', 'unsubscribe'],
      blocks: [
        {
          type: 'p',
          text: 'The bell in the top bar shows your latest notifications. Your full list is at [Notifications](/client/dashboard/notifications).',
        },
        { type: 'h', text: 'Choose what you receive' },
        {
          type: 'steps',
          items: [
            'Open **Notifications** from the menu.',
            'In the preferences table, each **Category** has columns for **In-app**, **Email** and **Push**.',
            'Switch email or push on or off for each category. In-app notifications are always on, so you never miss something important.',
          ],
        },
        { type: 'h', text: 'Turn on push notifications' },
        {
          type: 'steps',
          items: [
            'Press **Enable push notifications**.',
            'When your browser asks, choose **Allow**.',
            'If it says notifications are blocked, allow them for this site in your browser settings and try again.',
          ],
        },
        {
          type: 'note',
          tone: 'warning',
          text: 'If others can see your phone or computer, consider leaving push off. Notifications can appear on a lock screen.',
        },
      ],
      related: ['account-and-security/account-settings'],
    },
    {
      slug: 'export-your-data',
      title: 'Download a copy of your data',
      summary: 'Export everything MyVow holds about you as a single JSON file.',
      audience: ['member', 'coach', 'ambassador'],
      keywords: ['data export', 'gdpr', 'download', 'copy of my data', 'subject access'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **Settings** in your dashboard.',
            'Scroll to **Your data**.',
            'Press **Export my data**. A JSON file downloads with everything MyVow holds for you.',
          ],
        },
        {
          type: 'p',
          text: 'In the ChatRestore workspace you can also export your conversations from **Settings**. For any other privacy request, write to privacy@myvow.online. Our [Privacy Policy](/privacy) explains what we hold and why.',
        },
      ],
      related: ['account-and-security/delete-your-account', 'account-and-security/privacy-and-cookies'],
    },
    {
      slug: 'delete-your-account',
      title: 'Delete your account',
      summary: 'Permanently delete your MyVow account from Settings.',
      audience: ['member', 'coach', 'ambassador'],
      keywords: ['close account', 'remove account', 'delete me', 'erase'],
      blocks: [
        {
          type: 'note',
          tone: 'warning',
          text: 'Deleting your account is permanent. Export your data first if you want to keep a copy. Cancel any paid plan first so you are not charged again.',
        },
        {
          type: 'steps',
          items: [
            'Open **Settings** in your dashboard.',
            'Scroll to the bottom and find **Delete account**.',
            'Type **DELETE** in the box to confirm.',
            'Press **Permanently delete**.',
          ],
        },
        {
          type: 'p',
          text: 'Some records must be kept by law even after deletion, for example payment records and safety logs. These are kept separately from your identity. See the [Privacy Policy](/privacy).',
        },
        {
          type: 'p',
          text: 'If the button reports an error, [contact support](/help/contact) and we will complete the deletion for you.',
        },
      ],
      related: ['account-and-security/export-your-data'],
    },
    {
      slug: 'privacy-and-cookies',
      title: 'Privacy, cookies and your safety',
      summary: 'How MyVow protects what you share, and where to change cookie choices.',
      audience: ['everyone'],
      keywords: ['privacy', 'cookies', 'encryption', 'anonymous', 'who can see', 'hipaa'],
      blocks: [
        {
          type: 'list',
          items: [
            'Your journal is private. Nobody else can read it, including coaches.',
            'ChatRestore conversations are encrypted. A reviewer only sees a conversation if you, or the safety system, asks for a human review, and reviewers work from a pseudonym rather than your name.',
            'Community posts can be anonymous. Other members see your display name or nothing at all, never your email.',
            'Change your cookie choices at any time on [Cookie Preferences](/cookie-preferences).',
          ],
        },
        {
          type: 'p',
          text: 'Read the full [Privacy Policy](/privacy), the [Notice of Privacy Practices](/npp) and the [Responsible AI Policy](/responsible-ai). Found a security problem? See our [Responsible Disclosure Policy](/responsible-disclosure).',
        },
      ],
      related: ['account-and-security/export-your-data', 'chatrestore/quick-exit'],
    },
  ],
}
