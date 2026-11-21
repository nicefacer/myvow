import type { HelpCategory } from '@/lib/help/types'

export const COMMUNITY: HelpCategory = {
  slug: 'community',
  title: 'Community, groups and friends',
  description: 'Safe rooms, anonymous posts, groups, prayer circles, friends, testimonies, events and reporting a problem.',
  icon: 'MessagesSquare',
  articles: [
    {
      slug: 'safe-rooms',
      title: 'Post in the community safe rooms',
      summary: 'Share an encouragement, a struggle or a question in a moderated room, anonymously if you wish.',
      audience: ['member', 'coach', 'ambassador', 'staff'],
      keywords: ['forum', 'post', 'anonymous', 'village', 'rooms', 'share', 'ask a question'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Choose **Community** in your dashboard menu, or open [the Covenant Safe Community](/client/dashboard/community).',
            'Under **Safe Rooms**, pick the room that fits your season (for example infidelity, infertility or separation).',
            'Optionally add a **Title**, then write your post.',
            'Post it. You will see **Your post has been shared safely.**',
          ],
        },
        {
          type: 'p',
          text: 'Posts show your display name or "Community Member", never your email. Some posts are checked by a moderator first and show **Pending review** in **My Posts** until they are approved.',
        },
        { type: 'h', text: 'Reply, encourage and follow' },
        {
          type: 'list',
          items: [
            'Press the heart to encourage a post.',
            'Press **Follow thread** to be notified of new replies.',
            'Repost a post with an optional note to share it with your friends.',
            'Write a comment underneath to reply.',
          ],
        },
      ],
      related: ['community/manage-your-posts', 'community/report-a-problem'],
    },
    {
      slug: 'manage-your-posts',
      title: 'Edit or delete your posts',
      summary: 'Find everything you have posted in My Posts, and edit or delete it.',
      audience: ['member', 'coach', 'ambassador', 'staff'],
      keywords: ['my posts', 'edit post', 'delete post', 'remove'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Open **Community** and choose the **My Posts** tab.',
            'Find the post. Its status shows if it is pending review.',
            'Open the menu on the post and choose edit to change the title or text, or delete to remove it.',
          ],
        },
      ],
      related: ['community/safe-rooms'],
    },
    {
      slug: 'report-a-problem',
      title: 'Report a post or someone\'s conduct',
      summary: 'Tell MyVow when somebody behaved badly. Conduct reports go to moderation, never to the money.',
      audience: ['everyone'],
      keywords: ['report', 'abuse', 'harassment', 'block', 'moderation', 'flag', 'conduct'],
      blocks: [
        {
          type: 'steps',
          items: [
            'On the post, message or profile, choose the report option.',
            'Describe **What was said or done, and when**. Quote it if you can.',
            'Press **Send the report**.',
          ],
        },
        {
          type: 'p',
          text: 'A moderator reviews it. A conduct report can lead to someone losing their account, but it cannot change a refund. If your problem is about money for a session or order, raise a claim instead; see [Raise a claim](/help/orders-and-payments/raise-a-claim).',
        },
      ],
      related: ['orders-and-payments/raise-a-claim'],
    },
    {
      slug: 'groups',
      title: 'Join a group or apply to lead one',
      summary: 'Private, member-run groups. Join with an invite code, or apply to lead a group on Covenant Stander.',
      audience: ['member'],
      keywords: ['group', 'small group', 'invite code', 'lead a group', 'leader', 'directory'],
      blocks: [
        { type: 'h', text: 'Join a group' },
        {
          type: 'steps',
          items: [
            'Find a group in the public [Groups directory](/groups/directory), or get an **Invite code** from the group leader.',
            'Open **Groups** in your dashboard.',
            'Enter the invite code and press **Join**.',
            'The group appears in **My groups**. Open it to read **Posts**, use **Chat** and see **Program activities**.',
          ],
        },
        {
          type: 'p',
          text: 'To leave, open the group and press **Leave group**.',
        },
        { type: 'h', text: 'Apply to lead a group (Covenant Stander and above)' },
        {
          type: 'steps',
          items: [
            'Open **Groups** and choose **Apply to lead a group**.',
            'Fill in **Group name**, **Description**, **Meeting mode** (in person or **Online (no physical venue)**), **Meeting schedule** and **Contact info**.',
            'Enter the **Attested member count**: at least 5. No names or member details are collected.',
            'Press **Submit application**. An admin reviews it; track it under **My applications**.',
            'Once approved, choose a placement and pay to go live in the directory, or press **Submit for promotion**.',
          ],
        },
      ],
      related: ['community/prayer-circles', 'staff-and-ambassadors/group-oversight'],
    },
    {
      slug: 'prayer-circles',
      title: 'Prayer circles and live prayer sessions',
      summary: 'Vetted, led prayer circles private to their members, with live sessions and recordings. A Miracle Mirror feature.',
      audience: ['member'],
      keywords: ['prayer', 'circle', 'live', 'video', 'recording', 'pray together'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Choose **Prayer Circles** in your dashboard menu.',
            'Join an open circle. Each circle has a member limit.',
            'Share a **Prayer request** with the circle, and pray for others.',
            'When a live session is scheduled you will see **Live session scheduled**; join when it shows **Live session in progress**.',
          ],
        },
        { type: 'h', text: 'Leaders: schedule a live session' },
        {
          type: 'steps',
          items: [
            'Open the circle and choose to schedule a session.',
            'Pick a date and time in the future and save.',
            'Start the session when it is time. Invite a friend if you wish.',
            'End the session when you are done. Members can watch the recording for 7 days under **Recordings**.',
          ],
        },
      ],
      related: ['community/friends', 'getting-started/plans-and-pricing'],
    },
    {
      slug: 'friends',
      title: 'Friends, following and invitations',
      summary: 'Discover and follow members, share to your feed, chat privately and invite people to MyVow.',
      audience: ['member', 'coach', 'ambassador', 'staff'],
      keywords: ['friends', 'follow', 'feed', 'chat', 'invite', 'referral', 'affiliate reward'],
      blocks: [
        {
          type: 'table',
          head: ['Tab', 'What it does'],
          rows: [
            ['Feed', 'Posts from people you follow. Share an encouragement, a win or something educative.'],
            ['Discover', 'People you might know. Press **Follow**; the button changes to **Following**.'],
            ['Chat', 'Private conversations with people you follow.'],
            ['Invite', 'Invite friends from your contacts or by link.'],
          ],
        },
        { type: 'h', text: 'Invite a friend and earn a free month' },
        {
          type: 'steps',
          items: [
            'Open **Friends** and choose **Invite**.',
            'Share your invitation link by message or email.',
            'When 10 people you invited become paying members, you receive one month of Covenant Stander free. It stacks with any plan you already have and never downgrades you.',
          ],
        },
      ],
      related: ['community/prayer-circles'],
    },
    {
      slug: 'testimonials',
      title: 'Share your testimony (written, video or live)',
      summary: 'Tell what God has done in your marriage. Every testimony is reviewed before it appears on the wall.',
      audience: ['member', 'coach', 'ambassador', 'staff'],
      keywords: ['testimony', 'testimonial', 'story', 'video', 'live', 'wall'],
      blocks: [
        { type: 'h', text: 'Written or video testimony' },
        {
          type: 'steps',
          items: [
            'Open **Testimonials** and choose **Share your story**.',
            'Add a **Title (optional)** and write **Your testimony**. You can attach **Your video testimony** too.',
            'Press **Submit for review**. You will see **Thank you for sharing.**',
            'Follow its progress in **My submissions**. Once approved it appears on the **Wall**.',
          ],
        },
        { type: 'h', text: 'Live testimony with friends' },
        {
          type: 'steps',
          items: [
            'Choose to give a live testimonial and invite friends you choose.',
            'Share your story live. The session is recorded.',
            'End the session. Your recording becomes a testimonial after review.',
          ],
        },
      ],
      related: ['community/friends'],
    },
    {
      slug: 'coach-forums',
      title: 'Coach forums',
      summary: 'Branded discussion forums run by coaches for the people they serve.',
      audience: ['member'],
      keywords: ['coach forum', 'discussion', 'students'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Choose **Coach Forums** in your dashboard menu.',
            'Open the forum of a coach you follow or have bought from.',
            'Read discussions, search them, and post your own. You can delete your own posts.',
          ],
        },
      ],
      related: ['coaching/find-a-coach'],
    },
    {
      slug: 'events',
      title: 'Find and register for events',
      summary: 'Browse workshops, retreats and live sessions, and register free or with a ticket.',
      audience: ['everyone'],
      keywords: ['event', 'workshop', 'retreat', 'register', 'ticket', 'webinar'],
      blocks: [
        {
          type: 'steps',
          items: [
            'Browse [Events](/events), or open **Events** in your dashboard.',
            'Open an event to see the details, date and host.',
            'Press **Register free**, or buy a ticket for a paid event (checkout opens).',
            'You will see **You are registered**. Your events are listed under **My registrations**.',
          ],
        },
        {
          type: 'p',
          text: 'Retreats are included with Miracle Mirror. Want to host an event? See [Host and promote an event](/help/for-coaches/events-and-blog).',
        },
      ],
      related: ['for-coaches/events-and-blog'],
    },
  ],
}
