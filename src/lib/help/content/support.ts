import type { HelpCategory } from '@/lib/help/types'

export const CONTACT_SUPPORT: HelpCategory = {
  slug: 'contact-support',
  title: 'Contact support',
  description: 'Live chat, email, WhatsApp, Telegram and tickets: how to reach the MyVow team and what to expect.',
  icon: 'LifeBuoy',
  articles: [
    {
      slug: 'how-to-get-help',
      title: 'How to get help from MyVow',
      summary: 'Every way to reach the support team, which one to choose, and when to expect a reply.',
      audience: ['everyone'],
      keywords: ['support', 'contact', 'help', 'customer service', 'reach us', 'channels'],
      blocks: [
        {
          type: 'p',
          text: 'Start with this Help Center: most questions are answered in a few steps. If you still need us, every channel below reaches the same MyVow support team, and every message is tracked in one inbox so nothing is lost.',
        },
        {
          type: 'table',
          head: ['Channel', 'Best for'],
          rows: [
            ['Support assistant', 'Instant answers about plans, billing and limits, any time. In your dashboard under **Support**.'],
            ['Live chat', 'Talking to a person in real time. Covenant Stander and Miracle Mirror.'],
            ['Ticket', 'Anything that needs investigating. Signed-in members use **Support** in the dashboard; visitors use the form on [Contact support](/help/contact).'],
            ['Email', 'Writing at length or attaching files. support@myvow.online.'],
            ['WhatsApp', 'Messaging from your phone.'],
            ['Telegram', 'Messaging from Telegram.'],
          ],
        },
        {
          type: 'p',
          text: 'See every channel that is open right now, with links, on [Contact support](/help/contact).',
        },
        { type: 'h', text: 'When we reply' },
        {
          type: 'p',
          text: 'MyVow is a small team, not a 24-hour call centre. On the Free plan, expect a reply to a ticket or email within a couple of days. Paid plans are handled first. Live chat is answered whenever an agent is online; if nobody is, leave your message and we reply by email.',
        },
        {
          type: 'note',
          tone: 'safety',
          text: 'Support is not monitored overnight and is not an emergency service. If you are in danger call 911, call or text 988, or call the National Domestic Violence Hotline on 1-800-799-7233.',
        },
        { type: 'h', text: 'Please do not send us' },
        {
          type: 'list',
          items: [
            'Your password or a verification code. We will never ask for them.',
            'Full card numbers. Payments are handled by Stripe and we can look them up without them.',
            'Details of your marriage you would not want a support agent to read. Support agents are not counsellors; for that, use ChatRestore or a coach.',
          ],
        },
      ],
      related: [
        'contact-support/live-chat',
        'contact-support/submit-a-ticket',
        'contact-support/email',
        'contact-support/whatsapp',
        'contact-support/telegram',
      ],
    },
    {
      slug: 'support-assistant',
      title: 'Ask the support assistant',
      summary: 'An instant AI helper for questions about plans, billing and ChatRestore limits, which can open a ticket for you.',
      audience: ['member', 'coach', 'ambassador', 'staff'],
      keywords: ['ai support', 'assistant', 'instant answer', 'bot'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **Support** in your dashboard ([member Support](/client/dashboard/support)).',
            'Type your question in **Ask the support assistant**, for example "Why can I not send more messages?"',
            'Read the answer. If it cannot help, it offers to open a ticket with your question already filled in.',
          ],
        },
        {
          type: 'p',
          text: 'The assistant is free on every plan. It answers questions about MyVow itself; it is not ChatRestore and does not give marriage advice.',
        },
      ],
      related: ['contact-support/submit-a-ticket'],
    },
    {
      slug: 'live-chat',
      title: 'Chat live with the support team',
      summary: 'Open the chat window, talk to a person in real time, and get the transcript by email.',
      audience: ['member'],
      keywords: ['live chat', 'chat with agent', 'talk to someone', 'real time', 'chat bubble'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Sign in. Live chat is included with Covenant Stander and Miracle Mirror.',
            'Open [Contact support](/help/contact) and press **Start live chat**, or press the chat bubble in the corner of any Help Center page. In your dashboard, **Support** has the same button.',
            'Type your question. You are signed in to the chat automatically, so the agent knows which account you are asking about and you do not need to share your email.',
            'An agent replies in the window. If nobody is online, leave your message; the reply comes by email and appears in the chat next time you open it.',
            'When it is done you may be asked to rate the conversation.',
          ],
        },
        {
          type: 'note',
          tone: 'tip',
          text: 'Signing in on a shared computer? Signing in as someone else starts a fresh chat, so no one sees another person\'s conversation.',
        },
        {
          type: 'p',
          text: 'On the Free plan? Use the support assistant, a ticket, email, WhatsApp or Telegram, all free, or [upgrade](/help/getting-started/upgrade-or-cancel).',
        },
      ],
      related: ['contact-support/how-to-get-help'],
    },
    {
      slug: 'submit-a-ticket',
      title: 'Submit a support ticket',
      summary: 'Describe your problem once and follow the conversation until it is solved.',
      audience: ['everyone'],
      keywords: ['ticket', 'support request', 'case', 'report a bug', 'problem'],
      blocks: [
        { type: 'h', text: 'If you have a MyVow account' },
        {
          type: 'steps',
          items: [
            'Sign in and open **Support** in your dashboard ([member Support](/client/dashboard/support)).',
            'Choose the **New ticket** tab.',
            'Enter a **Subject**, an optional **Category** (for example Billing, Account, Technical) and describe the problem under **How can we help?**',
            'Press **Submit ticket**.',
            'Follow it in **My tickets**. The status shows **OPEN**, **PENDING**, **ANSWERED** or **CLOSED**. Open a ticket to read replies and answer them; the thread refreshes by itself.',
          ],
        },
        { type: 'h', text: 'If you cannot sign in' },
        {
          type: 'steps',
          items: [
            'Go to [Contact support](/help/contact) and scroll to **Submit a ticket**.',
            'Enter your name and the email you want the reply sent to.',
            'Choose a category, write a subject and describe the problem.',
            'Complete the captcha and press **Send ticket**. You get a reference number.',
            'Our reply arrives by email. Reply to that email to continue the conversation.',
          ],
        },
        {
          type: 'note',
          tone: 'tip',
          text: 'Good tickets get faster answers: say what you were trying to do, what happened instead, the page you were on, and the device and browser you used.',
        },
      ],
      related: ['contact-support/how-to-get-help'],
    },
    {
      slug: 'email',
      title: 'Email support',
      summary: 'Write to support@myvow.online from any mail app.',
      audience: ['everyone'],
      keywords: ['email', 'mail', 'support@myvow.online', 'attachment'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Write to support@myvow.online from the email address on your MyVow account, so we can find it.',
            'Put a short summary in the subject line.',
            'Attach screenshots if they help.',
            'Our reply comes from the same address. Reply to it to keep everything in one conversation.',
          ],
        },
        {
          type: 'p',
          text: 'For privacy requests (a copy of your data, a correction or deletion), write to privacy@myvow.online instead.',
        },
      ],
      related: ['contact-support/how-to-get-help'],
    },
    {
      slug: 'whatsapp',
      title: 'Message us on WhatsApp',
      summary: 'Reach the support team on our WhatsApp Business number.',
      audience: ['everyone'],
      keywords: ['whatsapp', 'wa', 'phone message', 'text'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open [Contact support](/help/contact) and press **WhatsApp**. On a phone this opens WhatsApp with a chat to MyVow; on a computer it opens WhatsApp Web.',
            'Send your question. Mention the email on your MyVow account if it is about your account.',
            'Replies come from the same verified MyVow business number.',
          ],
        },
        {
          type: 'note',
          tone: 'warning',
          text: 'Only trust the number shown on myvow.online. MyVow will never message you first asking for a password, a code or a payment.',
        },
        {
          type: 'p',
          text: 'WhatsApp only lets businesses reply freely for 24 hours after your last message. If we answer later, our reply may arrive as a short template message; reply to it to continue.',
        },
      ],
      related: ['contact-support/how-to-get-help'],
    },
    {
      slug: 'telegram',
      title: 'Message us on Telegram',
      summary: 'Start a chat with the MyVow support bot on Telegram.',
      audience: ['everyone'],
      keywords: ['telegram', 'bot', 'tg'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open [Contact support](/help/contact) and press **Telegram**, or search Telegram for the handle shown there.',
            'Press **Start** in the chat.',
            'Send your question. A person on the MyVow team replies in the same chat.',
          ],
        },
        {
          type: 'p',
          text: 'The bot passes your messages to our support inbox; it is not an AI and does not give automated answers.',
        },
      ],
      related: ['contact-support/how-to-get-help'],
    },
    {
      slug: 'complaints-and-disputes',
      title: 'Complaints, disputes and conduct',
      summary: 'Which route to take for a complaint about money, about someone\'s behaviour, or about MyVow.',
      audience: ['everyone'],
      keywords: ['complaint', 'dispute', 'escalate', 'unhappy', 'conduct', 'formal complaint'],
      blocks: [
        {
          type: 'table',
          head: ['Your complaint is about', 'What to do'],
          rows: [
            ['Money for a session, service or order', '[Raise a claim](/help/orders-and-payments/raise-a-claim) on the order.'],
            ['How someone behaved', '[Report their conduct](/help/community/report-a-problem).'],
            ['Your privacy or your data', 'Write to privacy@myvow.online.'],
            ['A security problem you found', 'Follow the [Responsible Disclosure Policy](/responsible-disclosure).'],
            ['MyVow itself', 'Submit a ticket with the category Something else, or use the [Contact page](/contact).'],
          ],
        },
      ],
      related: ['orders-and-payments/raise-a-claim', 'community/report-a-problem'],
    },
  ],
}
