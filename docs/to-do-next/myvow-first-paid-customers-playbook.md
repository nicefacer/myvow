# MyVow First Customers Playbook

Oct 31, 2026 · @newsguy

Start with the supply side and the gatekeepers, not with hurting women directly: sign 15 to 25 Christian counsellors and pastoral coaches, then 3 to 5 founding churches (Nigerian-diaspora and Black Protestant congregations first), and let their leaders bring women in. Every channel below is free; the cost is your time and honesty about what is built.

## What you can sell today

MyVow has three buyers, and only one can pay you online today. Read from `nicefacer/myvow` (branch `slice-12-client-fixes`, commit 53b679f):

| Buyer | What the code gives them now | How MyVow earns | Ready to sell? |
| --- | --- | --- | --- |
| Christian counsellors, therapists, pastoral coaches | Marketplace listing, NPI check against the national registry, own prices, intro offers, sliding scale, own discount codes, escrow payouts, client ratings, course builder to sell their own courses | 17% platform fee per paid session (`PLATFORM_TAKE_RATE`) | Yes, free to join. Booking calendar, video sessions and session notes are marked planned in `coach-marketplace.ts` |
| Churches | Roster portal, aggregate-only dashboard (never individuals), sermon upload so ChatRestore can quote their pastor | Community $199, Impact $399, Enterprise $799+ per month (`CHURCH_TIERS`) | Pilot only. `church/billing.ts` says no church can be billed yet; the church page invites a briefing |
| Women in marriage crisis | ChatRestore AI with verse checking and crisis screen, community rooms, journal check-ins, learning path, prayer circles (Miracle) | Covenant Stander and Miracle Mirror subscriptions via Stripe | Yes, once deployed. Deployment (Phase 1 of the pre-launch checklist) is still marked not built |

The community room names in the roadmap ("Healing From Strange Woman", "There Shall Be None Barren", "My Husband Is Cheating") speak the language of Nigerian and West African Pentecostal women. Meanwhile the crisis numbers (911, 988), NPI checks, 50-state group directory and HIPAA scope are all US. So your sharpest first market is African-diaspora and Black Protestant women in the US, reached through their churches and counsellors.

Fix these four things before you contact anyone, because prospects will check the site:

1. **Prices disagree across the code.** `pricing.ts` shows Covenant Stander at $9.99 and $19.99 in two tier lists, `UpgradePanel.tsx` shows $19/mo, `chatrestore-funding` shows $19.99, and coach checkout shows $9.99 and $29.99. Pick one price per plan.
2. **The homepage testimonial "MyVow saved our marriage" (David & Sarah M.) predates any users.** Remove it or replace it with a real one; a counsellor or pastor who spots it will not trust anything else you say. The FTC treats invented testimonials as deceptive.
3. **The Ambassador page promises laptops, iPads, a premium kit and full event reimbursement.** Unless that budget exists, scale it back before you recruit ambassadors.
4. **Deploy and do one real end-to-end test**: sign-up, ChatRestore, Stripe checkout, counsellor application and payout. Your first customers become your references, so their first session must work.

## Who to approach first

Go in this order: counsellors first because joining costs them nothing, churches second because they bring women in groups, and individual women last, through people they already trust.

| Rank | Segment | Why they say yes | What you offer them | First ask |
| --- | --- | --- | --- | --- |
| 1 | Christian counsellors, marriage coaches, new graduates | Need clients; a free listing with escrow and an NPI badge costs them nothing | Founding Counsellor status: free listing, fee waived on first 3 months of sessions (if you can afford it), course builder to sell their own programme | 20-minute demo, then a completed application |
| 2 | Nigerian and African-diaspora churches in the US (RCCG, MFM, Winners, Deeper Life, Christ Embassy, Dunamis, others) | Pastors carry marriage counselling alone; the language in your rooms is theirs; your founder shares their culture | Founding Church pilot: 90 days free, then the published Community tier | 30-minute briefing with the senior pastor or Women in Ministry lead |
| 3 | Black Protestant churches and marriage ministries | Same pastoral load; Lifeway's 2025 survey shows referral lists shrinking | Same pilot; a vetted Christian counsellor list they no longer have to maintain | Briefing with the marriage or women's ministry leader |
| 4 | Ministries serving betrayed wives and "standers" (Rejoice Marriage Ministries, Regeneration, Covenant Keepers, Sacred Standers, betrayal-trauma coaches) | Their women need support between sessions and at 2 a.m.; your Stander and Miracle plans speak their vocabulary | Referral partnership: a resource page for their women plus the ambassador affiliate commission | Podcast guest spot or a co-hosted free webinar |
| 5 | Women directly (infertility, infidelity, separation) | Free tier, anonymous community, crisis screen | Free account; Stander upgrade after they see value | Only through leaders' invitations and your pillar articles, never cold DMs |

Two things to avoid. Do not cold-message women in distress inside support groups: it is predatory, it breaks almost every group's rules, and one screenshot ends your reputation. And do not pitch biblical-counselling (ACBC) networks first; many oppose licensed therapy, which is half your marketplace.

## Where to find them without ads

Every source here is public and free. Build one spreadsheet of 150 names before you send a single message.

### Counsellors and coaches

| Source | What is there | How to use it |
| --- | --- | --- |
| [Christian Counselor Directory](https://christiancounselordirectory.com) | A-to-Z list of Christian therapists with their own websites | Pick 3 states with large African-diaspora populations (Texas, Georgia, Maryland) and note anyone listing marriage or couples work |
| NPPES NPI Registry API (npiregistry.cms.hhs.gov/api) | Every US licensed provider, searchable by taxonomy and state; free, no key | Pull taxonomy "Marriage & Family Therapist" by state, then check each practice website for faith language. Your app already verifies NPIs, so these people pass vetting |
| [American Association of Christian Counselors](https://en.wikipedia.org/wiki/American_Association_of_Christian_Counselors) | About 50,000 members; its yearly conference often draws over 5,000 | Members list publicly on their own sites; attend or volunteer at a regional event rather than buying an exhibitor booth |
| Christian counselling graduate schools: [Richmont](https://en.wikipedia.org/wiki/Richmont_Graduate_University) (Atlanta and Chattanooga, about 280 graduate students, a marriage and family therapy certificate), [Liberty](https://liberty.edu/online/divinity/masters/pastoral-counseling/marriage-family-studies) (MA Pastoral Counseling, Marriage & Family), [Regent](https://explore.regent.edu/?p=3514) (MA Marriage, Couple & Family Counseling) | New graduates and associates who need caseloads | Email the career office and the practicum coordinator; offer a free talk on building a faith-based practice |
| [XO Marriage coach network](https://xomarriage.com/mict) | Certified marriage-intensive coaches; certification costs $2,300 and includes a coach network year | Graduates list publicly; they need couples, and your escrow and course builder suit intensives |
| Psychology Today | Filter by faith (Christian) and specialty (marriage, infidelity) in any city | Read profiles; contact through their own websites, not the directory's message box |

### Churches and ministries

| Source | What is there | How to use it |
| --- | --- | --- |
| [RCCG North America](https://www.rccgna.org/?p=617) | Over 800 parishes in the USA and Canada (2015 figure); public Parish Locator; Women in Ministry (wim.rccgna.org) and Pastors' Wives Forum (pwf.rccgna.org) | Start with the Women in Ministry and Pastors' Wives leads, then individual parishes in one zone |
| [Nigerian churches with US branches](https://www.legit.ng/nigeria/1703745-2026-full-list-15-nigerian-churches-branches-united-states) | 15 denominations: Winners, MFM, Deeper Life, Christ Embassy, Dunamis, House on the Rock, Salvation Ministries, KICC, COZA and more | Each publishes branch finders; list parishes in your 3 target states |
| [MFM USA](https://www.thisdaylive.com/2026/09/05/mfm-takes-deliverance-crusade-to-north-carolina-florida/) | Mega Region 2 under Pastor Olumide Oni held crusades in Burlington NC and Tampa FL in September 2026 | Watch for the next crusade; attend, meet the women's fellowship leaders in person |
| [Hampton University Ministers' Conference](https://atlantadailyworld.com/2026/06/05/at-hampton-black-clergy-weigh-faith-ai-and-change/) | More than 4,000 expected in June 2026, with AI on the agenda | Attend as a participant in 2027; the AI-in-ministry sessions gather exactly the pastors you want |
| [DivorceCare](https://www.divorcecare.org/divorcecare-leaders/what-god-did-through-divorcecare-in-2025) | 3,499 active groups in 2,077 churches in 2025; public group finder | Each listed church already runs a hurting-marriage ministry; its group leader is a warm contact |
| [re\|engage](https://reengage.org/about) | Watermark's marriage-restoration groups in hundreds of churches | Church pages name the group leaders; same pitch as DivorceCare |

### Women's communities, through their leaders

- **Standers:** [Rejoice Marriage Ministries](https://directory.libsyn.com/shows/view/id/fightforyourmarriage) runs the Fight For Your Marriage podcast (episode 244, October 2026, roughly every two weeks); [Covenant Keepers](https://covenantkeepersinc.snappages.site) holds an annual conference; [Sacred Standers](https://ifstudies.org/blog/standers-bear-witness-to-the-permanence-of-marriage) is an international Catholic stander group.
- **Betrayed wives:** [Regeneration Ministries](https://regenerationministries.org/start-here-wives/) runs wives' groups, coaching and two podcasts; independent betrayal coaches such as [Kendra Lee](https://christianpost.com/voice/how-churches-can-help-betrayed-spouses-navigate-trauma.html) write in The Christian Post.
- **Infertility:** church "Hannah" ministries and groups such as [Waiting in Hope](https://www.fox10tv.com/2023/08/17/waiting-hope-ministries-holding-womens-infertility-support-groups/).
- **Online:** Facebook groups for Nigerian women abroad, stander groups and Christian marriage groups. Message the admin, never the members, and offer a free live Q&A for the group.

## Step by step, segment by segment

Each approach leads with their problem, proves you understand their faith world, shows the product in under 10 minutes, and asks for one small yes.

### Counsellors and coaches

1. Read their site. Note their specialty, denomination cues and whether they take couples.
2. Email from your own address (not a bulk tool for the first 50). Open with their work, then one line on MyVow: couples who arrive already oriented, a verified NPI badge, escrow so they never chase invoices.
3. Ask for 20 minutes on Zoom. Show the counsellor dashboard: pricing page, discount codes, the application, and the course builder.
4. Say plainly what is not built yet: booking calendar, in-platform video, session notes. Your own code says this on the marketplace page; saying it first earns trust.
5. Ask them to apply while you are on the call. Approve them within 48 hours.
6. Ask for two names: "Who else in your network serves Christian couples?" Referrals from counsellors convert far better than cold lists.
7. Feature the first five on the homepage and in your pillar articles, with their permission.

### Churches (diaspora and Black Protestant)

1. Find the right door. For RCCG start with Women in Ministry or the Pastors' Wives Forum; elsewhere the women's fellowship or marriage ministry leader, not the senior pastor's inbox.
2. Get introduced if you possibly can. A Lagos or diaspora pastor you know, a counsellor you have signed, or a member of the congregation. A warm introduction beats any message.
3. Lead with the pastor's burden. Lifeway's 2025 survey of 1,516 pastors found only 52% still keep a counsellor referral list, down from 67% in 2015. MyVow gives them one, vetted.
4. Lead with privacy before features. Pastors' first fear is exposure. Say: "Your dashboard shows totals only. You will never see which member used it." This is built and tested in the code.
5. Address AI fears head-on. Barna (May 2026) found 94% of pastors worry AI will misinterpret scripture. Show the verse check: every quotation is matched word for word against the World English Bible, and an unverifiable verse is removed.
6. Offer the Founding Church pilot: 90 days free, onboarding done by you, a 15-minute announcement or women's meeting talk, and a short report at day 60.
7. At day 60, show the aggregate numbers and ask for the published Community price, or a reduced founding price you name in advance.

### Stander and betrayal ministries

1. Listen first. Play 3 episodes of their podcast and read their posts; use their words (stand, prodigal, covenant).
2. Offer value with no strings: a free resource for their women, or co-host a webinar on "What to do at 2 a.m. when you cannot call anyone".
3. Pitch a guest spot on their podcast, framed around the women, with MyVow mentioned once at the end.
4. Propose an affiliate partnership through your Ambassador programme so the ministry earns for every woman who upgrades.
5. Be careful on one point: stander ministries urge staying in the marriage, and your product must still put safety first. Make sure they know the crisis screen and domestic-violence hotline never switch off.

### Women directly

1. Publish the pillar articles you planned, aimed at searches like "husband cheating Christian advice" and "praying for my marriage restoration".
2. Go live once a week (Facebook or YouTube) with a counsellor you signed, answering anonymous questions.
3. Every piece ends with one action: start free on MyVow and join the safe community.
4. Never ask for an upgrade in the first conversation; let the free tier and the community do that.

## Scripts

Keep every first message under 120 words, personal in its first line, and ending in one question. Replace the brackets.

### Counsellor, first email

> **Subject:** Couples looking for a Christian counsellor in \[city\]
>
> Dear \[Name\],
>
> I read your page on \[specific: affair recovery / premarital work\]. \[One sentence on what struck you.\]
>
> I am building MyVow, a faith-based platform where women in struggling marriages get scripture-checked support around the clock and are referred to vetted Christian counsellors when they need a person. We verify your NPI, you set your own fees and discounts, and payments are held in escrow so you never chase invoices.
>
> We are choosing our first 20 Founding Counsellors. Could I show you the counsellor side in 20 minutes this week?
>
> &#91;Your name\], Founder, MyVow

### Church women's or marriage ministry lead, first message

> Dear Pastor / Mummy \[Name\],
>
> &#91;Introducer\] suggested I write to you. Many of our sisters carry marriage pain they cannot share in church: a husband who has strayed, years of waiting for a child, a separation nobody knows about.
>
> MyVow gives them a private place to pray, journal and talk at 2 a.m., checks every Bible verse before it is shown, and connects them to vetted Christian counsellors. The church sees only totals, never names.
>
> We are inviting five churches to a free 90-day pilot. May I brief you for 30 minutes?

### Podcast or ministry partnership

> Dear \[Host\],
>
> Your episode on \[title\] said \[one specific point\]; it is exactly what the women we serve need to hear.
>
> I would love to offer your listeners something practical: a conversation on how a woman standing for her marriage can stay spiritually and emotionally safe through the long nights. I can bring a licensed Christian counsellor with me.
>
> Would a guest spot in the next two months be possible?

### Facebook group admin

> Hello \[Name\], thank you for keeping this group safe. I run MyVow, a Christian marriage-support platform, and I would never post promotions here without your permission. Would your members value a free live Q&A with a licensed Christian counsellor? No selling during the session; your rules apply.

### Objections and honest answers

| They say | You answer |
| --- | --- |
| "AI cannot counsel." | "Agreed. It does not replace you or a counsellor; it holds people between sessions and hands them to a person." |
| "Will the church see who is struggling?" | "No. Totals only, and any figure smaller than a minimum group size is hidden." |
| "What does it cost?" | Counsellors: free to list, 17% only when they are paid. Churches: free for 90 days, then the published tier. |
| "Is it HIPAA compliant?" | "HIPAA covers sessions with licensed therapists booked through the marketplace, under a signed business associate agreement. AI chats are encrypted and pseudonymous but are not HIPAA records." (This matches your church page; never say more.) |
| "What if someone is in danger?" | "The conversation locks and shows 911, 988 and the domestic violence hotline; crisis numbers are always one tap away." |

## Follow-ups

Use five touches over about three weeks, each adding something new, then stop. Many yeses come on the second or third touch; anything past the fifth reads as pressure in ministry circles.

| Day | Channel | What to send |
| --- | --- | --- |
| 0 | Email or introducer | First message (scripts above) |
| 3 | Reply in the same thread | One useful thing: a 90-second screen recording of the part that matters to them (counsellor dashboard, church totals-only view, verse check) |
| 8 | Different channel: phone call, WhatsApp, or LinkedIn | "Did my note reach you?" plus one new fact, such as how many counsellors or churches have joined |
| 15 | Email | A short story or result from an existing pilot (real only), or an invitation to the next live Q&A |
| 22 | Email | Polite close: "I will not keep writing. If the timing changes, reply any time." Then set a reminder for 90 days |

After a yes:

- **Within 24 hours:** a thank-you, the meeting invite, and a one-page PDF they can forward to a board or senior pastor.
- **After the demo:** a recap with the exact next step and a date. For churches, a pilot agreement of one page.
- **During a pilot:** check in on days 7, 30 and 60; ask what members said, fix one thing they raise, and tell them you fixed it.
- **After 30 days live:** ask for a testimonial or a referral, in that order.

Cold email rules: send from a real address, include your postal address and an easy opt-out line (US CAN-SPAM Act), keep to 20 to 30 personal emails a day, and never add anyone to a newsletter without consent.

## First 30 days

The goal by day 30 is 15 counsellor applications, 3 churches in pilot and 1 podcast recorded.

1. **Days 1 to 5:** make the four fixes in the first section, deploy, run a full test. Build the 150-name spreadsheet: 60 counsellors, 60 churches, 30 ministries and group admins.
2. **Days 6 to 12:** email 10 counsellors a day. Call 5 people in your own network who know diaspora pastors and ask for introductions.
3. **Days 13 to 20:** brief the first churches. Pitch 5 podcasts. Run follow-ups on the counsellor list.
4. **Days 21 to 30:** first live Q&A with a signed counsellor; publish the first two pillar articles; ask every yes for two referrals.

| Metric | Target by day 30 |
| --- | --- |
| Personal messages sent | 150 |
| Reply rate | 15% or better (below 8%, rewrite the first line) |
| Demos or briefings held | 20 |
| Counsellor applications | 15 |
| Churches in pilot | 3 |
| Podcast or live appearances | 1 to 2 |
| Women signed up through partners | 50 |

Track every contact in one sheet with columns for name, segment, source, introducer, last touch, next touch date and status. It doubles as your evidence when you raise money or price the church tier.

## Sources

- Codebase: `nicefacer/myvow`, branch `slice-12-client-fixes` (`src/lib/pricing.ts`, `src/lib/coach-marketplace.ts`, `src/lib/church/billing.ts`, `src/app/(main)/church/page.tsx`, `src/app/(main)/ambassador/page.tsx`, `docs/PRE-LAUNCH-CHECKLIST.md`, phase 2 roadmap)
- [Lifeway Research: Pastors have increasingly complicated relationship with counseling (July 2025)](https://news.lifeway.com/2025/07/01/pastors-have-increasingly-complicated-relationship-with-counseling/)
- [Barna: AI is becoming a spiritual authority, even among practicing Christians (May 2026)](https://www.barna.com/research/christians-trust-ai-flourishing-spiritual-authority/)
- [RCCG North America operations](https://www.rccgna.org/?p=617)
- [Legit.ng: 15 Nigerian churches with US branches (2026)](https://www.legit.ng/nigeria/1703745-2026-full-list-15-nigerian-churches-branches-united-states)
- [ThisDay: MFM crusades in North Carolina and Florida (Sept 2026)](https://www.thisdaylive.com/2026/09/05/mfm-takes-deliverance-crusade-to-north-carolina-florida/)
- [Atlanta Daily World: Hampton Ministers' Conference 2026](https://atlantadailyworld.com/2026/06/05/at-hampton-black-clergy-weigh-faith-ai-and-change/)
- [American Association of Christian Counselors (Wikipedia)](https://en.wikipedia.org/wiki/American_Association_of_Christian_Counselors)
- [Richmont Graduate University (Wikipedia)](https://en.wikipedia.org/wiki/Richmont_Graduate_University)
- [XO Marriage MICT certification](https://xomarriage.com/mict)
- [DivorceCare: 2025 in numbers](https://www.divorcecare.org/divorcecare-leaders/what-god-did-through-divorcecare-in-2025)
- [re|engage: about](https://reengage.org/about)
- [Fight For Your Marriage podcast (Rejoice Marriage Ministries)](https://directory.libsyn.com/shows/view/id/fightforyourmarriage)
- [Regeneration Ministries: start here, wives](https://regenerationministries.org/start-here-wives/)
- [Institute for Family Studies: standers](https://ifstudies.org/blog/standers-bear-witness-to-the-permanence-of-marriage)
- [Christian Post: how churches can help betrayed spouses](https://christianpost.com/voice/how-churches-can-help-betrayed-spouses-navigate-trauma.html)
