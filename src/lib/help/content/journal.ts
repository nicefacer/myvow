import type { HelpCategory } from '@/lib/help/types'

export const JOURNAL: HelpCategory = {
  slug: 'journal-and-progress',
  title: 'Journal and progress',
  description: 'Your private journal, marriage timeline, weekly check-ins, the Learning Path and couples link.',
  icon: 'BookMarked',
  articles: [
    {
      slug: 'private-journal',
      title: 'Write in your private journal',
      summary: 'A journal only you can read, with a mood for each entry.',
      audience: ['member', 'coach', 'ambassador', 'staff'],
      keywords: ['diary', 'entry', 'mood', 'feelings', 'private notes'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Choose **Journal** in your dashboard menu, or open [your journal](/client/dashboard/journal).',
            'Under **New Private Entry**, pick **How are you feeling?**.',
            'Write what is on your heart. Nobody else can read it.',
            'Save. You will see **Entry safely locked away.** and the entry appears in your list below.',
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Journal entries are private to you. Coaches, church leaders and MyVow staff cannot read them. ChatRestore only reads your journal if you switch on the Journal connector.',
        },
      ],
      related: ['journal-and-progress/marriage-timeline', 'journal-and-progress/weekly-check-in'],
    },
    {
      slug: 'marriage-timeline',
      title: 'Record events on your marriage timeline',
      summary: 'Document important moments over time so patterns become visible.',
      audience: ['member'],
      keywords: ['timeline', 'events', 'boundary', 'tracker', 'patterns', 'record'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **Journal** and scroll to **Marriage Timeline**.',
            'Add an event and choose an **Event Type**: Important conversation, Positive progress, Boundary established, Boundary broken, or Suspected contact.',
            'Add **Notes (Optional)** with brief details, and save. Press **Cancel** to discard.',
          ],
        },
        {
          type: 'p',
          text: 'Documenting events over weeks helps you, and a counsellor if you choose to share it, see what is actually changing.',
        },
      ],
      related: ['journal-and-progress/private-journal'],
    },
    {
      slug: 'weekly-check-in',
      title: 'Complete your weekly progress check-in',
      summary: 'Rate how the week went in a few areas and watch the trend over recent weeks.',
      audience: ['member'],
      keywords: ['check-in', 'progress', 'weekly', 'rating', 'mood tracker'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **Journal** and find the weekly check-in card.',
            'Press **Start Progress Check-In** (or **Update This Week\'s Check-In** if you already started).',
            'Rate each area for this week. Anything you skip shows as **Not rated yet**.',
            'Press **Save Check-In**.',
          ],
        },
        {
          type: 'p',
          text: '**Recent weeks** shows your previous check-ins so you can see the direction of travel. Check-ins are free on every plan.',
        },
      ],
      related: ['journal-and-progress/learning-path'],
    },
    {
      slug: 'learning-path',
      title: 'The Learning Path (Matrimony+)',
      summary: 'Guided marriage journey modules with quizzes and homework, on coach.myvow.online.',
      audience: ['member'],
      keywords: ['matrimony+', 'journey', 'modules', 'quizzes', 'homework', 'gamified', 'village'],
      blocks: [
        {
          type: 'p',
          text: 'Matrimony+ (coach.myvow.online) is MyVow\'s guided restoration space. Sign in with your MyVow account. It includes:',
        },
        {
          type: 'list',
          items: [
            '**Journey**: modules such as The Covenant Core, Communication Traps, Emotional First Aid, The Forgiveness Challenge, Rebuilding Trust and Setting Boundaries, with quizzes and homework (Covenant Stander and above).',
            '**Prayer**: a private place for prayers, petitions and testimonies. Mark a prayer **Answered** or archive it.',
            '**The Village**: the community with topic groups and the **Anonymous Question Box**.',
            '**Meet your coach**: the coach marketplace.',
          ],
        },
        {
          type: 'steps',
          items: [
            'Go to coach.myvow.online and sign in.',
            'Open **Journey** and choose the first unlocked module.',
            'Read or watch the lesson, then complete the quiz and the homework to unlock the next module.',
          ],
        },
      ],
      related: ['journal-and-progress/couples-link', 'getting-started/plans-and-pricing'],
    },
    {
      slug: 'couples-link',
      title: 'Link your spouse (couples mode)',
      summary: 'Invite your spouse to share journey progress and take on joint challenges. A Miracle Mirror feature.',
      audience: ['member'],
      keywords: ['spouse', 'husband', 'wife', 'couples', 'link account', 'joint'],
      blocks: [
        {
          type: 'p',
          text: 'Couples mode lets you and your spouse see each other\'s daily streaks and progress on Marriage Journeys, and gives you joint challenges. Both of you agree to this openly before it starts.',
        },
        {
          type: 'steps',
          items: [
            'On coach.myvow.online, open your dashboard and choose **Link Your Spouse**.',
            'Enter your **Spouse\'s Email Address** and send the invitation.',
            'Your spouse receives an email and signs in or creates an account.',
            'Each of you reads **The Vulnerability Agreement**: your spouse will see your daily streaks and login activity and your progress on Marriage Journeys, and you will both be assigned joint challenges. Accept with **I Accept the Risk.**',
            'Once both of you accept, your progress is linked.',
          ],
        },
        {
          type: 'note',
          tone: 'safety',
          text: 'Only link accounts if it is safe to do so: your spouse will see when you log in. If that could put you at risk, do not link, and talk to the numbers in [If you are in crisis](/help/getting-started/if-you-are-in-crisis).',
        },
      ],
      related: ['journal-and-progress/learning-path'],
    },
  ],
}
