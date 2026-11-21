import type { HelpCategory } from '@/lib/help/types'
import { PLAN_MESSAGE_CAP, ROLLING_WINDOW_HOURS } from '@/lib/chatrestore/caps'

export const CHATRESTORE: HelpCategory = {
  slug: 'chatrestore',
  title: 'ChatRestore (AI companion)',
  description: 'Talking with ChatRestore, pathways, counselling modes, message limits, safety features and the workspace.',
  icon: 'Sparkles',
  articles: [
    {
      slug: 'what-is-chatrestore',
      title: 'What is ChatRestore?',
      summary: 'A scripture-anchored AI companion for the hours between counselling sessions. It is software, not a person and not a therapist.',
      audience: ['everyone'],
      keywords: ['ai', 'chatbot', 'assistant', 'companion', 'myvow ai'],
      blocks: [
        {
          type: 'p',
          text: 'ChatRestore listens, offers Bible-grounded encouragement and practical next steps, and points you to a human when you need one. You can use it inside your member dashboard or in its own workspace at chatrestore.myvow.online.',
        },
        {
          type: 'list',
          items: [
            'Answers are anchored in Scripture and cite where they come from.',
            'It remembers context within your conversations so you do not have to repeat your story (Covenant Stander and above keep personal memory).',
            'A safety system reads every message. If you may be at risk, the conversation stops and emergency help is shown.',
            'You can ask a trained person to review your conversation at any time.',
          ],
        },
        {
          type: 'note',
          tone: 'warning',
          text: 'ChatRestore is not a counsellor, a therapist or an emergency service. It can be wrong. For decisions about your safety, your health or the law, talk to a qualified person.',
        },
        {
          type: 'p',
          text: 'Read how it works, its limits and how it is tested in the [Responsible AI Policy](/responsible-ai).',
        },
      ],
      related: ['chatrestore/start-a-conversation', 'chatrestore/message-limits'],
    },
    {
      slug: 'start-a-conversation',
      title: 'Start your first conversation',
      summary: 'Read and accept the AI disclosure once, choose a pathway, then type or speak your first message.',
      audience: ['member'],
      keywords: ['first chat', 'consent', 'disclosure', 'pathway', 'begin'],
      blocks: [
        {
          type: 'steps',
          items: [
            'In your dashboard menu choose **ChatRestore**, or open [ChatRestore](/client/dashboard/chatrestore).',
            'The first time, a **Before you begin** page explains what the AI companion is and is not. Read it to the end.',
            'Press **I certify the above and wish to continue**. You only do this once.',
            'Under **Choose Your Pathway**, pick the 7-day guided journey that fits where you are (see the table below). You can change it later.',
            'Type your message in the box and press send. To speak instead, press the microphone (your browser must support voice input).',
          ],
        },
        {
          type: 'table',
          head: ['Pathway', 'For when'],
          rows: [
            ['The First 72 Hours', 'Immediate stabilisation after discovering betrayal. Finding your anchor in Christ.'],
            ['Boundaries and Communication', 'Establishing safe physical and emotional boundaries while protecting your peace.'],
            ['Rebuilding Trust', 'For husbands who have shown the fruit of repentance. Taking small steps forward.'],
            ['Navigating Separation', 'Physical or emotional separation when safety or repentance is absent.'],
            ['Communication Repair', 'Rebuilding safe, honest conversation after silence, contempt or defensiveness.'],
            ['After the Storm', 'Life after restoration begins: guarding the peace, integrating what you learned, and walking forward.'],
          ],
        },
      ],
      related: ['chatrestore/counselling-modes', 'chatrestore/restoration-plan'],
    },
    {
      slug: 'counselling-modes',
      title: 'Choose a counselling mode',
      summary: 'Biblical, clinical (evidence-based) or integrated: how each mode shapes the answers you get.',
      audience: ['member'],
      keywords: ['mode', 'biblical counselling', 'clinical', 'integrated', 'evidence based'],
      blocks: [
        {
          type: 'p',
          text: 'Use the **Counselling mode** selector at the top of the conversation to choose how ChatRestore approaches your questions.',
        },
        {
          type: 'table',
          head: ['Mode', 'What it does'],
          rows: [
            ['Biblical counselling', 'Biblical principles, scriptural encouragement, theological interpretation and pastoral guidance.'],
            ['Clinical counselling (evidence-based)', 'Psychological assessment, therapeutic interventions, emotional regulation and relationship research.'],
            ['Integrated counselling (combined)', 'Evidence-based psychological methods alongside relevant biblical principles, without forcing theological interpretations onto clinical problems.'],
          ],
        },
        {
          type: 'p',
          text: 'The safety system works the same in every mode.',
        },
      ],
      related: ['chatrestore/start-a-conversation'],
    },
    {
      slug: 'message-limits',
      title: 'Message limits',
      summary: 'How many ChatRestore messages each plan includes, and what happens when you reach the limit.',
      audience: ['member'],
      keywords: ['limit', 'cap', 'quota', 'how many messages', 'reached limit'],
      blocks: [
        {
          type: 'table',
          head: ['Plan', 'Messages'],
          rows: [
            ['Free', `${PLAN_MESSAGE_CAP.FREE} messages in any rolling ${ROLLING_WINDOW_HOURS} hours`],
            ['Covenant Stander', `${PLAN_MESSAGE_CAP.STANDER} messages in any rolling ${ROLLING_WINDOW_HOURS} hours`],
            ['Miracle Mirror', 'No message cap'],
          ],
        },
        {
          type: 'p',
          text: `The window rolls: each message counts for ${ROLLING_WINDOW_HOURS} hours after you send it, then frees up again. When you reach the limit you will see **You have reached your message limit for now** with the time you can continue, and an option to upgrade.`,
        },
        {
          type: 'note',
          tone: 'safety',
          text: 'The limit never applies to a crisis. If you are at risk, ChatRestore responds and shows emergency help whatever your count.',
        },
      ],
      related: ['getting-started/plans-and-pricing'],
    },
    {
      slug: 'quick-exit',
      title: 'Quick exit (the safe-room control)',
      summary: 'Instantly hide ChatRestore behind an ordinary daily readings page if someone may see your screen.',
      audience: ['member'],
      keywords: ['panic button', 'hide', 'escape', 'safe room', 'someone watching', 'decoy'],
      blocks: [
        {
          type: 'p',
          text: 'In a conversation there is a small, low-contrast gold cross with no caption. It is designed not to draw attention on a monitored device.',
        },
        { type: 'h', text: 'Three ways to trigger it' },
        {
          type: 'list',
          items: [
            'Click or tap the small gold cross.',
            'Press the **Escape** key twice quickly.',
            'On a phone, swipe quickly across the cross.',
          ],
        },
        { type: 'h', text: 'What happens' },
        {
          type: 'list',
          items: [
            'The screen immediately changes to a **Daily Readings and Community Calendar** page.',
            'Conversation data stored in the browser is cleared.',
            'The page title changes and the Back button leads to the readings page, not the chat.',
          ],
        },
        {
          type: 'note',
          tone: 'tip',
          text: 'Your conversation is still saved safely in your account. Sign in again later, on a device you trust, to continue.',
        },
      ],
      related: ['getting-started/if-you-are-in-crisis', 'account-and-security/privacy-and-cookies'],
    },
    {
      slug: 'request-a-human',
      title: 'Request a human review',
      summary: 'Ask a trained person to read your conversation and respond, and withdraw the request if you no longer need it.',
      audience: ['member'],
      keywords: ['human', 'escalate', 'talk to a person', 'review my case', 'pastor'],
      blocks: [
        {
          type: 'steps',
          items: [
            'In the conversation, press **Request A Human Help Now** (shown under **Need a human perspective?**).',
            'Optionally write **What should the reviewer focus on**.',
            'Send it. The button changes to **Review Requested**.',
            'A member of the MyVow pastoral team reviews the conversation, working from a pseudonym, and replies in the conversation or by notification.',
          ],
        },
        {
          type: 'p',
          text: 'Changed your mind? Press **I no longer need this - withdraw my request**. The request shows **Request withdrawn**.',
        },
        {
          type: 'note',
          tone: 'safety',
          text: 'A human review is not an emergency response. If you are in danger, call 911 or the numbers in [If you are in crisis](/help/getting-started/if-you-are-in-crisis).',
        },
      ],
      related: ['chatrestore/find-a-counsellor', 'staff-and-ambassadors/review-queue'],
    },
    {
      slug: 'find-a-counsellor',
      title: 'Find a counsellor or coach from a conversation',
      summary: 'When it would help, ChatRestore can show you vetted counsellors and coaches who match what you are facing.',
      audience: ['member'],
      keywords: ['counsellor', 'counselor', 'coach', 'handoff', 'referral', 'recommend'],
      blocks: [
        {
          type: 'steps',
          items: [
            'When ChatRestore suggests talking to someone, press **Yes, show me counsellors**.',
            'Browse the vetted counsellors and coaches it suggests. Each card links to their profile.',
            'Open a profile to message them, see their services or request a session. See [Find and book a coach](/help/coaching/find-a-coach).',
          ],
        },
        {
          type: 'p',
          text: 'Before your first session with a clinical counsellor you will be asked to read and accept their disclosure, the same way you did for ChatRestore.',
        },
      ],
      related: ['coaching/find-a-coach'],
    },
    {
      slug: 'restoration-plan',
      title: 'Your 7-day restoration plan',
      summary: 'Turn the next steps ChatRestore gives you into a gentle plan for the week.',
      audience: ['member'],
      keywords: ['plan', 'week', 'next steps', 'restoration plan', 'prayer plan', 'fasting'],
      blocks: [
        {
          type: 'p',
          text: 'Your pathway frames a 7-day journey. The plan view lets you put a day and a time against a next step, carry a step forward when the day passes rather than marking it failed, and hold the week in view.',
        },
        {
          type: 'steps',
          items: [
            'Open **Plan** in the ChatRestore workspace sidebar, or go to [your restoration plan](/chatrestore/plan).',
            'Add a next step from your conversation and choose a day.',
            'Mark steps done as you go. Unfinished steps move forward to the next day.',
          ],
        },
        {
          type: 'p',
          text: 'Reminders are sent only if you ask for them, and never name what the reminder is about. Miracle Mirror members can also ask for custom AI prayer and fasting plans.',
        },
      ],
      related: ['chatrestore/workspace'],
    },
    {
      slug: 'workspace',
      title: 'The ChatRestore workspace: chats, projects, collections and connectors',
      summary: 'Organise conversations into projects, save passages to collections, choose connectors, and manage your ChatRestore settings.',
      audience: ['member'],
      keywords: ['workspace', 'projects', 'collections', 'connectors', 'rename chat', 'delete chat', 'export chats', 'settings'],
      blocks: [
        {
          type: 'p',
          text: 'The full workspace lives at chatrestore.myvow.online/app and uses the same MyVow account. Its sidebar has these sections:',
        },
        {
          type: 'table',
          head: ['Section', 'What you can do'],
          rows: [
            ['Chats', 'Search, open, rename or delete past conversations. Deleting cannot be undone.'],
            ['Projects', 'Press **New project**, give it a name and a colour, and keep related conversations together. Archive or delete a project when you are done.'],
            ['Collections', 'Save verses, quotes and notes. Press **New item** to add one.'],
            ['Plan', 'Your restoration plan for the week.'],
            ['Connectors', 'Switch optional tools on or off: the Scripture index, your journal, your calendar, documents and more. Human escalation is part of the safety floor and always stays on.'],
            ['Settings', 'Your account, plan, cancel your subscription, export your conversations, or delete your ChatRestore account.'],
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Connectors you do not switch on are never used. A connector that reads documents only reads the folders you name, and you are shown exactly what it can do before it is turned on.',
        },
      ],
      related: ['chatrestore/restoration-plan', 'account-and-security/export-your-data'],
    },
  ],
}
