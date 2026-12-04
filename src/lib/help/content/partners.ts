import type { HelpCategory } from '@/lib/help/types'
import { CHURCH_TIERS } from '@/lib/pricing'

export const CHURCHES: HelpCategory = {
  slug: 'churches',
  title: 'For churches',
  description: 'Bringing your congregation onto MyVow: plans, the church dashboard, members, sermons and billing.',
  icon: 'Church',
  articles: [
    {
      slug: 'myvow-for-churches',
      title: 'MyVow for churches and how to start',
      summary: 'What a church gets, the plans, and how to request a briefing.',
      audience: ['church', 'everyone'],
      keywords: ['church', 'congregation', 'ministry', 'pastor', 'briefing', 'demo'],
      blocks: [
        {
          type: 'list',
          items: [
            'ChatRestore for your members, grounded in Scripture and, if you choose, in your own sermons.',
            'Automated safety guardrails and crisis contacts that point to your church.',
            'The Christian counsellor marketplace for when a member needs more help.',
            'Aggregate congregation insights. Leaders never see an individual member\'s conversations.',
          ],
        },
        {
          type: 'table',
          head: ['Plan', 'Members and price'],
          rows: CHURCH_TIERS.map((t): [string, string] => [t.name, `${t.size}, ${t.price}${t.cadence.replace('/', ' a ')}. ${t.blurb}`]),
        },
        {
          type: 'steps',
          items: [
            'Read [MyVow for Churches](/church).',
            'Fill in **Request a Church Briefing** with your name, role, church email and average weekly attendance.',
            'The MyVow team contacts you to set up your church and its administrator account.',
          ],
        },
      ],
      related: ['churches/church-dashboard'],
    },
    {
      slug: 'church-dashboard',
      title: 'Use the church dashboard',
      summary: 'Invite members, upload sermons, set your theology sources and manage billing.',
      audience: ['church'],
      keywords: ['church dashboard', 'invite members', 'roster', 'sermon', 'billing', 'seats'],
      blocks: [
        {
          type: 'p',
          text: 'Open the [church dashboard](/church/dashboard). The top cards show **Active members**, **Member seats**, **Sermons indexed** and **Congregational engagement**.',
        },
        { type: 'h', text: 'Invite members' },
        {
          type: 'steps',
          items: [
            'In **Members**, enter an email address under **Invite by email** and send.',
            'The member receives an email and joins with their own MyVow account. The **Status** changes to **Joined** when they accept.',
            'Press **Remove** next to someone to take them off your church roster.',
          ],
        },
        { type: 'h', text: 'Upload a sermon' },
        {
          type: 'steps',
          items: [
            'In the sermon section, enter the sermon title.',
            'Paste the transcript, or choose an audio file (up to 25 MB).',
            'Tick the copyright and rights confirmation.',
            'Press **Upload and Ingest Sermon**. You will see **Sermon submitted successfully and queued for indexing.**',
            'To remove one, choose **Take down sermon**. This deletes its transcript, its search index and any stored recording.',
          ],
        },
        {
          type: 'p',
          text: 'Every search is filtered to your church, so your sermons are only used in answers to your own members.',
        },
        { type: 'h', text: 'Theology sources' },
        {
          type: 'p',
          text: 'Choose which sources your members\' answers may draw on, from **Our own material only** to **The wider corpus**, and curate positions on doctrinal subjects with Bible references (checked against the World English Bible).',
        },
        { type: 'h', text: 'Plan and billing' },
        {
          type: 'p',
          text: 'In **Plan and billing**, start a subscription by card or open the billing portal to change your card or plan. If you see **Payment failed - please update your card**, update it there to keep your seats.',
        },
      ],
      related: ['churches/myvow-for-churches'],
    },
  ],
}

export const STAFF_AND_AMBASSADORS: HelpCategory = {
  slug: 'staff-and-ambassadors',
  title: 'For ambassadors, staff and admins',
  description: 'The ambassador dashboard, group oversight, the support desk, the pastoral review queue and the admin panel.',
  icon: 'Users',
  articles: [
    {
      slug: 'ambassador-dashboard',
      title: 'The ambassador dashboard',
      summary: 'What ambassadors can do: host events, write, sell, refer and oversee groups.',
      audience: ['ambassador'],
      keywords: ['ambassador', 'volunteer', 'partner', 'referrals', 'host'],
      blocks: [
        {
          type: 'p',
          text: 'Become an ambassador through the [Ambassador program](/ambassador); an admin approves applications. Sign in at [/auth/a/login](/auth/a/login).',
        },
        {
          type: 'table',
          head: ['Section', 'What it is for'],
          rows: [
            ['Referrals', 'Your referral link and results. Some reporting is still being built.'],
            ['Blog Drafts', 'Write posts for review.'],
            ['Host Events', 'List events you run.'],
            ['My Shop', 'Sell products.'],
            ['Earnings', 'Your wallet and payouts.'],
            ['Group Oversight', 'Keep an eye on the groups assigned to you.'],
          ],
        },
        {
          type: 'p',
          text: 'Ambassadors also have the member tools: ChatRestore, journal, community, groups, prayer circles and friends.',
        },
      ],
      related: ['for-coaches/events-and-blog', 'for-coaches/earnings-and-payouts', 'staff-and-ambassadors/group-oversight'],
    },
    {
      slug: 'group-oversight',
      title: 'Group oversight',
      summary: 'See activity across groups you oversee and flag one for an administrator.',
      audience: ['ambassador', 'coach', 'staff'],
      keywords: ['oversight', 'groups', 'flag', 'moderate'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **Group Oversight** in your dashboard.',
            'Review each group\'s **Members**, **Status** and **Last activity**.',
            'If something looks wrong, flag the group. You will see **Flagged. An administrator has been notified.**',
          ],
        },
      ],
    },
    {
      slug: 'support-desk',
      title: 'Staff: answering support',
      summary: 'Work the in-app ticket queue and the Chatwoot inbox for email, WhatsApp, Telegram, live chat and web tickets.',
      audience: ['staff', 'admin'],
      keywords: ['support queue', 'tickets', 'claim ticket', 'chatwoot', 'agent', 'inbox', 'reply'],
      blocks: [
        { type: 'h', text: 'In-app tickets from signed-in members' },
        {
          type: 'steps',
          items: [
            'Open [Support](/staff/dashboard/support) in the staff dashboard and choose the **Queue** tab.',
            'Open a ticket and claim it before replying, so two people do not answer the same one. Tickets marked **Priority** come from paid plans.',
            'Write your reply and send. The member is notified and the status becomes **ANSWERED**.',
            'Close the ticket when it is resolved.',
          ],
        },
        { type: 'h', text: 'Chatwoot: every other channel' },
        {
          type: 'steps',
          items: [
            'Sign in to the MyVow Chatwoot dashboard with the agent account an admin created for you.',
            'Open **Conversations**. Each inbox is one channel: Website (live chat), Email, WhatsApp, Telegram and Help Center Tickets.',
            'Assign a conversation to yourself, reply, and use canned responses (type /) for common answers.',
            'Add labels, then resolve the conversation when it is done. A satisfaction survey is sent if it is switched on.',
          ],
        },
        {
          type: 'note',
          tone: 'safety',
          text: 'If anyone in any channel says they are in danger, give them 911, 988 and 1-800-799-7233 at once, then escalate to the pastoral team. Do not wait for a ticket to be assigned.',
        },
        {
          type: 'p',
          text: 'Conduct reports and dispute tickets are routed separately: conduct goes to moderation and never changes a refund; disputes go through the claim process.',
        },
      ],
      related: ['contact-support/how-to-get-help', 'staff-and-ambassadors/review-queue'],
    },
    {
      slug: 'review-queue',
      title: 'Staff: the pastoral review queue',
      summary: 'Claim, review and complete ChatRestore cases that members or the safety system asked a person to see.',
      audience: ['staff', 'admin'],
      keywords: ['review queue', 'cases', 'escalation', 'pastoral', 'reveal identity'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **Reviews** in the staff dashboard (or ChatRestore cases in the admin panel).',
            'Cases are ordered by priority. Read **What was asked**.',
            'Press **Claim this case**. A case **Held by another reviewer** cannot be claimed.',
            'Review the conversation, which is shown under a pseudonym, and respond.',
            'Press **Complete this case** when done.',
          ],
        },
        {
          type: 'note',
          tone: 'warning',
          text: 'Only reveal a member\'s identity when safety requires it. **Reveal and record** asks for a reason, is rate limited, and writes a permanent audit entry.',
        },
      ],
      related: ['chatrestore/request-a-human'],
    },
    {
      slug: 'admin-panel',
      title: 'Admins: a tour of the admin panel',
      summary: 'Where each administrative task lives in the admin panel.',
      audience: ['admin'],
      keywords: ['admin', 'administrator', 'panel', 'approve', 'payouts', 'users', 'settings'],
      blocks: [
        {
          type: 'p',
          text: 'Sign in at [/auth/d/login](/auth/d/login) and open the [Admin panel](/admin). Some pages can be granted to staff members individually from **Access grants**.',
        },
        {
          type: 'table',
          head: ['Area', 'Pages'],
          rows: [
            ['People', 'Users, Staff, Coaches and coach applications, Ambassador and staff applications, Volunteers, Access grants, Audit log.'],
            ['Content', 'Blog, Content approval, Contents management, Media, Knowledge, Events, Promotions, Products, Course reviews, Certificate reviews.'],
            ['Community', 'Community, Community rooms, Community moderation, Group applications, Group oversight, Prayer circles, Journal.'],
            ['ChatRestore', 'Cases, Milestones, Moderation, Pathways, Quality, Revenue, Counsellor standards, On-demand pastors.'],
            ['Money', 'Orders, Course sales, Bookings, Disputes, Payouts, Wallets, Platform fee, Shop fee, Boost pricing, Finance report, Payroll, Beneficiaries.'],
            ['Churches', 'Church briefings.'],
            ['Messages', 'Contact messages, Notifications, Broadcast, Reports and newsletter analytics.'],
            ['Platform', 'Settings, Mission critical, To do next.'],
          ],
        },
        {
          type: 'p',
          text: 'Setting up and running the Chatwoot support desk is described in the operator runbook in the repository (deploy/chatwoot/README.md).',
        },
      ],
      related: ['staff-and-ambassadors/support-desk'],
    },
  ],
}
