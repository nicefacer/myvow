# MyVow Launch: Sales Templates, Pricing Review and Break-Even

11 November 2026 · Launch market: African-diaspora and Black Protestant Christians in the US · Launch in two weeks, no customers yet

This document gives the exact words to turn a free member into a paying one, the exact words to move a coach's practice onto Matrimony+, an honest review of the price list, the break-even arithmetic, and the route to the first paying customer. It builds on `myvow-first-paid-customers-playbook.md` (who to approach and where to find them) and does not repeat it.

Three rules run through every template:

1. **Nothing here claims a customer, a result or a number MyVow does not have.** There are no users yet, so there are no testimonials, no "thousands of women", no success rates. Founding offers are real limits, not invented scarcity.
2. **Never sell at a crisis moment.** The safety pipeline is free on every plan and the code keeps it that way (`src/lib/plans.ts`). No upgrade prompt, email or message is triggered by a crisis, an SOS or a "get me a human" message.
3. **Say what is not built.** The booking calendar, in-platform video and session notes are marked planned in `src/lib/coach-marketplace.ts`. Coaches hear that from you first.

## 1. Where MyVow sits in the market (now to 2027)

### The niche

MyVow is not a Bible app and not a therapy app. It is the only product in this comparison that combines all four of: marriage-crisis focus, scripture that is verified before it is shown, a crisis lock, and a handoff to a vetted human counsellor. The sharpest first audience is the one the product already speaks to: women standing for a marriage in African-diaspora and Black Protestant churches in the US.

### Competitors and what they charge

Prices below came from a web search on 11 November 2026. Several sources disagreed with each other, so check each live pricing page before quoting any figure publicly.

| Competitor | What it is | Price found | What it lacks that MyVow has |
| --- | --- | --- | --- |
| Bible Chat | General AI Bible chatbot; the developer claims over 25 million downloads | $9.99/month, $29.99/year, $2.99/week | Marriage focus, crisis lock, human counsellor |
| Hallow | Catholic prayer and meditation | About $9.99/month, about $60 to $70/year | AI conversation about your marriage, counsellor handoff |
| Pray.com | Prayer and audio content | About $12.99/month, about $60/year | Same |
| Paired | Secular couples app; claims 8 million downloads | About $14.99/month, $70 to $75/year, per person | Faith, crisis support, works when only one spouse takes part |
| Lasting | Secular marriage-counselling app | About $11.99/month, $78 to $80/year | Faith, live counsellor |
| BetterHelp, Faithful Counseling | Online therapy subscriptions | $240 to $400 a month reported for BetterHelp | Affordability, 2 a.m. availability |
| A private Christian counsellor | One session | Commonly $100 or more | Availability between sessions |
| Psychology Today (for coaches) | Therapist directory | $29.95/month flat, whether or not it sends a client | Payments, courses, AI support between sessions |
| Headway, Alma (for coaches) | Insurance-based practice platforms | Headway about $9.99 per session; Alma about $125/month plus a share of claims | Faith framework, private-pay coaching |
| Kajabi and similar (for coaches) | Course platforms | About $119/month reported | Clients |

### The market to 2027

- **Faith apps are a growing paid category.** One market report values spiritual wellness apps at about $2.4 billion in 2025, growing about 14% a year to 2032. Reports on this sector disagree widely, so treat the figure as direction, not fact.
- **Christian AI chat is already crowded and cheap.** General Bible chatbots cluster at $30 to $70 a year. MyVow cannot win as "another Bible chatbot"; it wins as marriage-crisis care.
- **Trust in AI is the buying objection through 2027.** Barna's May 2026 study (cited in the existing playbook) found 94% of pastors worry AI will misinterpret scripture. MyVow's word-for-word verse check against the World English Bible is the direct answer and should lead every pitch.
- **Subscription apps are concentrating at the top.** Adapty's 2026 benchmark reports that the top 10% of apps take 95% of subscription revenue. A narrow niche with a clear promise is the realistic way in for a new app.
- **Annual plans and short trials dominate.** RevenueCat's 2026 report shows more apps moving to trials of four days or less, and longer trials converting better (about 42% trial-to-paid for 17 to 32 day trials against about 26% for 4 days or less). MyVow has neither a trial nor an annual plan today.

## 2. Pricing review: is it saleable?

Short answer: **the coach fee and the church plans are saleable as they stand. Covenant Stander is saleable only when it is sold against counselling, not against Bible apps. Miracle Mirror is not yet worth $49.99 on what the code delivers.**

### What the code actually charges and delivers

| Plan | Price | What a buyer is told | What the code enforces today |
| --- | --- | --- | --- |
| Basic | Free | Village forums, question box, check-ins, 12 ChatRestore messages every 3 hours | The 12-message cap (`src/lib/chatrestore/caps.ts`) |
| Covenant Stander | $19.99/month | Learning Path, 80 messages every 3 hours, quizzes and homework | The 80-message cap, group-leader applications, AI blog tools. **The Learning Path has no plan check, so free members get it too** |
| Miracle Mirror | $49.99/month | Unlimited ChatRestore, custom prayer and fasting plans, couples-linked progress, retreats, priority support | Unlimited messages and prayer circles. **No custom prayer and fasting plan feature or member-side couples link was found in the code, and nothing checks the retreat or priority-support entitlements** |
| Coach marketplace | 17% plus the card processor's fee, only on paid sessions | No listing fee, no monthly fee | Enforced in the escrow ledger, with the worked example $100.00 session, $17.00 fee, $3.20 processor, $79.80 payout |
| Church | $199, $399, $799+ a month | Congregation access | Church checkout is connected through Stripe |

### Seven findings, most important first

1. **The paid plans advertise more than the code delivers.** Stander lists the Learning Path, which is free in practice. Miracle lists prayer and fasting plans, couples linking and retreats, which are not enforced or not built. Selling these as they stand risks refunds and chargebacks in the first month, and the FTC treats advertising a feature you do not deliver as deceptive. Either gate and build them, or remove them from `MATRIMONY_TIERS` and `MYVOW_AI_TIERS` before launch. The plans demo video in `marketing/demo-videos` already shows only what is enforced.
2. **The free allowance is too generous to create upgrades.** 12 messages every 3 hours is up to 96 messages a day. Most people in distress will never reach the cap, and reaching the cap is the only upgrade trigger the product has. Recommended: keep 12 per window but add a daily ceiling of about 25, or keep the volume and make memory and the 7-day restoration plan the paid difference. This is an owner-confirmed number, so it is your decision; crisis messages must stay uncounted either way.
3. **$19.99 is double the faith-app norm and one-fifth of one counselling session.** Next to Bible Chat or Hallow at about $10 it looks expensive. Next to a $100 session or a $240+ therapy subscription it looks small. So every sales surface must anchor on counselling: "less than one-fifth of a single session" and "about 67 cents a day".
4. **There is no annual plan.** Only monthly Stripe prices exist. Annual plans are where most subscription-app revenue comes from, they pay cash upfront when you most need it, and they cut churn. Recommended: Stander $119.99/year (about $10 a month, in line with the category) and Miracle $299.99/year.
5. **There is no trial and no promo code.** The checkout route creates a plain subscription. Recommended: a 7-day free trial of Stander offered at the moment the cap is reached, and promotion codes switched on in Stripe Checkout so founding and church offers can exist.
6. **Miracle Mirror needs a human in it to be worth $49.99.** Unlimited chat alone is a weak step up from 80 messages every 3 hours. The strongest fix uses what is already built: include one 30-minute intro session with a vetted counsellor each month, or priority counsellor matching. That is the thing a Bible app cannot copy.
7. **17% is fair for a client MyVow sends, and too high for a client the coach brings.** Typical marketplace take rates run 15% to 30%, so 17% with no monthly fee is competitive for new referrals. But "move your practice here" asks a coach earning $6,000 a month from existing clients to hand over $1,020 of it. Almost none will. Recommended: a bring-your-own-client rate of 5% (or 0% for the first 6 months) on clients the coach imports, and 17% on clients MyVow refers. This needs a change to the fee terms and `FEE_TERMS_VERSION`, so it is your decision. Until then, the honest pitch is "new MyVow clients first, existing clients when it suits you" (template in section 4).

### Smaller points

- The referral reward (one free month of Stander for every 10 paid referrals, `src/lib/referral-rewards.ts`) is too far away to motivate anyone. Recommended: one free month for every 3 paid referrals.
- `src/app/coach/(main)/dashboard/couple-link/page.tsx` shows an invite link on a different domain (`app.healinghomes.global`). Fix before any coach sees it.
- `docs/to-do-next/myvow-first-paid-customers-playbook.md` says churches cannot be billed. That is out of date: church checkout is connected.

## 3. Break-even

### What one customer is worth each month

| Source | Price | Card fee (2.9% + 30c) | AI cost (estimate) | Left over |
| --- | --- | --- | --- | --- |
| Covenant Stander, bought on the web | $19.99 | $0.88 | about $0.60 | **about $18.50** |
| Miracle Mirror, bought on the web | $49.99 | $1.75 | about $1.50 | **about $46.70** |
| Covenant Stander, bought in the mobile app (15% store fee) | $19.99 | $3.00 | about $0.60 | **about $16.40** |
| One active coach billing $2,000 a month through escrow | 17% | paid by the coach | none | **$340** |
| One church on Community | $199 | $6.07 | shared | **about $190** |

The AI cost is an estimate from the Together AI rate in `src/lib/pricing.ts` ($0.20 per million input tokens, $0.60 per million output) for a paying member sending about 600 messages a month. Measure the real figure in the first month; it is the one number that can move this table. A free member costs roughly 5 cents a month.

### How many customers cover your costs

You said the business costs $500 to $2,000 a month to run. Assuming 85% of subscribers choose Stander and 15% Miracle, an average subscriber leaves about $22.70.

| Monthly cost | Subscribers alone | Or coaches alone (at $2,000 billed each) | Or a realistic mix |
| --- | --- | --- | --- |
| $500 | 22 | 2 | 10 subscribers + 1 coach |
| $1,000 | 44 | 3 | 20 subscribers + 2 coaches |
| $2,000 | 88 | 6 | 35 subscribers + 2 coaches + 3 churches |

### When

This is a projection, not a promise. It assumes you follow the 30-day outreach plan in the existing playbook, add the annual plan and trial, and keep costs inside the range you gave.

| Month after launch | Free members | Paying subscribers | Active coaches | Churches paying | Monthly margin | Covers $500? | Covers $2,000? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 150 | 5 | 2 | 0 | about $450 | Nearly | No |
| 2 | 400 | 14 | 4 | 0 | about $1,000 | Yes | No |
| 3 | 800 | 28 | 6 | 1 | about $1,850 | Yes | Nearly |
| 4 | 1,300 | 45 | 8 | 2 | about $2,750 | Yes | **Yes** |
| 6 | 2,500 | 90 | 12 | 3 | about $4,650 | Yes | Yes |

Coach figures assume a new coach bills only about $600 a month through MyVow at first (about $100 to MyVow), not $2,000. Subscriber figures assume about 3.5% of free members pay. **Expect break-even in month 2 at $500 a month of costs and in month 4 at $2,000.** If the free cap and the paid-plan gaps in section 2 are left as they are, assume conversion closer to 1% and push each date out by about three months.

## 4. How to get the first paying customer

The fastest dollar is not a stranger finding the site. It is one of these three, in this order, all inside the two weeks before launch and the first week after.

| # | Route | Why it is fastest | Exact steps |
| --- | --- | --- | --- |
| 1 | **A coach brings one existing client through escrow** | The client already trusts the coach and already pays them. MyVow earns 17% of a real session in week one | Sign 5 founding coaches before launch day (template 4A). On the onboarding call ask each: "Is there one client you would run through MyVow this month so we can test payouts together?" Walk the first payment through with them on a call |
| 2 | **Founding Stander offer to your own network** | People who know you buy before strangers do, and their feedback fixes the first-week bugs | Create one Stripe promotion code for the first 100 members: Stander at $9.99 a month for as long as they stay. Send template 3D to 50 people personally by WhatsApp. Ask each for one forward |
| 3 | **One church women's fellowship** | One trusted leader brings 20 to 50 women in one evening | Use the church script in the existing playbook. Do a 15-minute live walk-through at a women's meeting and show the QR code on screen. Offer the founding code to that room |

Target for day 7 after launch: 1 escrow payment, 10 founding Standers, 1 church meeting held. Do the Stripe live-mode test in `docs/PRE-LAUNCH-CHECKLIST.md` (Phase 3) first; a failed first payment costs you the reference.

## 5. Sales templates: free member to paid

### 5A. The upgrade moments

Ask only at these moments, and never during or within 24 hours after a crisis screen.

| Moment | What she has just felt | What to show |
| --- | --- | --- |
| She reaches the 12-message cap | "I was in the middle of something" | Template 5B |
| Her third day in a row using ChatRestore | "This is helping" | Template 5C, email 3 |
| She finishes a Learning Path module | Progress | "Keep going" with the Stander plan |
| She asks for a counsellor | "I need a person" | The counsellor directory first. Miracle only if a session is included |
| Day 7 after sign-up, active at least 3 days | Habit | Template 5C, email 4 with the founding offer |

### 5B. Cap-reached screen (in the app)

> **You have used your 12 free messages for now.**
>
> They come back at [time]. If you are in danger or need a person, that is always free: tap **Get help now**.
>
> If you would rather keep going tonight, Covenant Stander gives you 80 messages every 3 hours and the full Learning Path, for $19.99 a month. That is about 67 cents a day, and less than a fifth of one counselling session.
>
> **[Keep going with Covenant Stander]**   [Wait until [time]]
>
> Cancel any time in Settings. You keep the plan until the period you paid for ends.

Why it works: it says the true limit and when it lifts, puts safety above the sale, anchors the price on counselling, and gives a real choice. If you add the trial, the button becomes "Try Covenant Stander free for 7 days".

### 5C. Email sequence for a new free member

Send from a named person. Each email has one job and one link. Stop the sequence the moment she upgrades. Suppress it for 7 days after any crisis event.

**Email 1, at sign-up. Subject: You are not standing alone**

> Dear [first name],
>
> Thank you for trusting MyVow with something this heavy.
>
> Here is what you have, free, from today: ChatRestore, any hour, with every Bible verse checked word for word before you see it. The Village, where other women are standing too. A daily check-in that takes one minute.
>
> And one promise: if you are ever in danger, help is one tap away and never costs anything.
>
> Start with one honest sentence tonight: [link to ChatRestore]
>
> [Founder name], MyVow

**Email 2, day 2. Subject: Why we check every verse**

> [First name], you may have seen AI tools quote verses that do not exist. In something as serious as your marriage, that is not acceptable.
>
> So ChatRestore checks every quotation against the Bible text, word for word, before it reaches you. If a verse cannot be verified, it is removed.
>
> It is an AI companion, not a counsellor and not your pastor. When you need a person, it will point you to one.
>
> Ask it what is on your heart today: [link]

**Email 3, day 4, only if she has used ChatRestore on 2 or more days. Subject: The next step after the first week**

> [First name], most of the women we built MyVow for told us the same thing: the nights are the hardest, and prayer feels harder when you do not know what to do next.
>
> That is what the Learning Path is for: short, ordered lessons on standing, boundaries, forgiveness and rebuilding trust, with something to do after each one.
>
> It comes with Covenant Stander, along with 80 ChatRestore messages every 3 hours. $19.99 a month, about 67 cents a day.
>
> See the plan: [link]

**Email 4, day 7. Subject: A founding place, if you want it**

> [First name], we are a new ministry and you are one of our first members.
>
> For our first 100 members, Covenant Stander is $9.99 a month for as long as you stay. [N] places are left. We will not extend it; when they are gone the price is $19.99.
>
> Use code FOUNDING at checkout: [link]
>
> If this is not the season for it, stay on the free plan as long as you need. It is a real plan, not a trial.

**Email 5, day 14, only if she is still active and has not upgraded. Subject: One question**

> [First name], may I ask what is holding you back from Covenant Stander? Reply with one word: price, timing, trust, or not needed. I read every reply myself.

The replies to email 5 are your pricing research. Thirty answers will tell you more than any benchmark.

### 5D. WhatsApp message to your own network (founding offer)

> Hello [name]. After two years of work, MyVow opens on [date]. It is a Christian marriage-support platform: an AI companion that checks every Bible verse before showing it, a private community of women standing for their marriages, and vetted Christian counsellors when someone needs a person.
>
> I am opening 100 founding memberships at $9.99 a month instead of $19.99, and I wanted you to hear it from me first. You can start free and decide later: [link]
>
> If someone comes to mind who is carrying something heavy in her marriage, would you forward this to her?

### 5E. Objections and honest answers

| She says | You answer |
| --- | --- |
| "It is too expensive." | "One counselling session is usually over $100. Stander is $19.99 for the whole month, and the free plan stays free if this is not the time." |
| "Can I trust AI with scripture?" | "You should not trust it blindly, and we do not ask you to. Every verse is checked word for word against the Bible text before you see it, and it will tell you it is not a pastor or a counsellor." |
| "Who sees what I write?" | "Your conversations are encrypted. Your church, if it is a partner, sees totals only and never names." |
| "My husband will not take part." | "You can start alone. Most women here did." |
| "I just need a real person." | "Then start there. Here are the vetted counsellors: [link]. ChatRestore is for the hours between sessions." |

## 6. Sales templates: moving a coach's practice to Matrimony+

### The honest position

A coach will move for three reasons, in this order: new clients, less admin, more income per client through courses. Lead with those. Do not open with the technology.

Until a lower rate for imported clients exists (finding 7 in section 2), sell the move in two stages: list now and take MyVow referrals at 17%; bring existing clients over when the coach sees the tools save them time. If you adopt the 5% bring-your-own-client rate, use the bracketed lines.

### 6A. First email

> **Subject:** Your practice, without the admin
>
> Dear [Name],
>
> I read your page on [specific: affair recovery, premarital work]. [One true sentence about what struck you.]
>
> I am the founder of MyVow. Our counsellor platform, Matrimony+, was built for Christian marriage counsellors who are tired of running five tools: a directory listing that charges every month whether or not it sends anyone, a payment app, a course site, and a spreadsheet for invoices.
>
> On Matrimony+ you get one storefront with your own prices and discounts, a course builder, and escrow that pays you when a milestone is confirmed, so you never chase an invoice. ChatRestore, our scripture-checked AI companion, supports your couples between sessions and is included at no charge.
>
> There is no listing fee and no monthly fee. We take 17% plus the card processor's fee, and only when you are paid. [Clients you bring with you are charged at 5%.]
>
> We are onboarding our first 20 Founding Counsellors personally, and I will move your services, prices and first course across for you. Could I show you in 20 minutes this week?
>
> [Your name], Founder, MyVow

### 6B. The 20-minute demo call

| Minute | Say and show |
| --- | --- |
| 0 to 3 | Ask: "What does your week look like outside the sessions? What do you pay each month for tools and listings?" Write down their numbers |
| 3 to 6 | Show the storefront: profile, services, their own prices, discount codes, the licence check |
| 6 to 9 | Show escrow: client pays, funds are held, the milestone is confirmed, the payout. Show the worked example: $100 session, $79.80 to them |
| 9 to 12 | Show the course builder. Ask: "What do you teach every couple in the first three sessions? That is your first course." |
| 12 to 15 | Show ChatRestore answering a between-sessions message with a verified verse. Say: "It is an AI companion, not a clinician. It hands a couple back to you; it does not replace you." |
| 15 to 17 | Say what is not built: "There is no booking calendar or in-platform video yet. For now you keep using your own Zoom and calendar. Session notes stay on your own system." |
| 17 to 20 | Use their numbers: "You told me you pay $[X] a month for tools. Here you pay nothing until you earn." Then the ask: "Shall we start your application now? It takes about 15 minutes and I will stay on the call." |

### 6C. The migration offer (send after the call)

> Dear [Name],
>
> Thank you for your time today. Here is what I will do for you as a Founding Counsellor:
>
> 1. Move your services, prices and bio into your storefront within 48 hours of approval.
> 2. Build your first course with you from material you already teach.
> 3. Walk your first client payment through escrow with you on a call, so you see the payout arrive.
> 4. Give you a short message you can send existing clients, if and when you choose to invite them.
>
> What is not built yet: booking calendar, in-platform video, session notes. You keep your own tools for those.
>
> Your application: [link]. I will review it within 48 hours.

### 6D. The message a coach sends to existing clients

> Dear [client], from [date] I am taking bookings and payments through Matrimony+, a Christian counselling platform. Nothing changes about our sessions. What you gain: secure payment that is only released to me after each session is complete, and free access to ChatRestore, a scripture-checked companion for the days between our sessions. Here is my page: [link]

### 6E. Follow-ups

| Day | Send |
| --- | --- |
| 3 | A 46-second video: `marketing/demo-videos/out/coaches.mp4` with one line, "This is the whole idea in under a minute." |
| 8 | "[N] counsellors have joined so far" (true number only), plus one question: "What would you need to see to try it with one client?" |
| 15 | An invitation to a live Q&A for counsellors with you and one signed coach |
| 22 | "I will not keep writing. If the timing changes, reply any time." |

### 6F. Coach objections

| They say | You answer |
| --- | --- |
| "17% is a lot." | "It is, for a client you already have, and I would not ask you to move those first. For a client we send you, it replaces a monthly listing fee that charges you whether or not anyone calls. You pay nothing until you are paid." |
| "I already have a website and Psychology Today." | "Keep both. This is one more door, with no monthly cost, and couples arrive already oriented to a biblical framework." |
| "You have no clients yet." | "Correct, we open on [date]. That is why founding counsellors get first position in the directory and my personal onboarding. I would rather say that than pretend." |
| "No calendar? No video?" | "Not yet. You keep Zoom and your calendar for now. Both are on the roadmap and I will tell you when they ship, not before." |
| "Is it HIPAA compliant?" | "Sessions with licensed therapists booked through the marketplace are covered under a signed business associate agreement. AI chats are encrypted but are not HIPAA records." |
| "Will the AI replace me?" | "It cannot and it says so. It holds people between sessions and sends them to you when they ask for a person." |

## 7. What to change before launch day

In order of effect on revenue:

1. Remove or build the paid features that are not enforced (Learning Path gate, prayer and fasting plans, couples link, retreats).
2. Add annual prices and promotion codes in Stripe; add a 7-day Stander trial at the cap.
3. Decide the free daily ceiling.
4. Decide the bring-your-own-client rate for coaches.
5. Fix the couple-link invite domain.
6. Put the three demo videos on the ChatRestore landing page, the coach page and the pricing section.

## Sources

- Codebase: `src/lib/pricing.ts`, `src/lib/plans.ts`, `src/lib/chatrestore/caps.ts`, `src/lib/coach-marketplace.ts`, `src/lib/referral-rewards.ts`, `src/lib/church/billing.ts`, `src/app/api/stripe/checkout/route.ts`, `docs/PRE-LAUNCH-CHECKLIST.md`
- [Bible Chat on the App Store](https://apps.apple.com/app/id6478649533) and [review of Bible Chat](https://learnofchrist.com/resources/bible-chat)
- [Hallow pricing summary (Toolradar)](https://toolradar.com/tools/hallow)
- [Paired on the App Store](https://apps.apple.com/app/id1469609343) and [Paired pricing history](https://apppricinglab.com/app/apple/1469609343)
- [Couples apps compared, 2026 (Unstar)](https://unstar.app/blog/paired-lasting-love-nudge-evergreen-cupla-couples-apps-ranked-2026)
- [RevenueCat, State of Subscription Apps 2026](https://www.revenuecat.com/state-of-subscription-apps-2026/)
- [Adapty, State of in-app subscriptions 2026](https://adapty.io/state-of-in-app-subscriptions-2026)
- [Spiritual wellness apps market report](https://www.thereportcubes.com/report-store/spiritual-wellness-apps-market-report)
- [Therapy directories compared](https://eseospace.com/blog/therapy-directories-compared/) and [Klarity on Psychology Today pricing](https://www.helloklarity.com/post/klarity-vs-psychology-today-for-therapists-who-want-more-patients-2026/)
- [Headway fee analysis (Therapist Rates)](https://buttondown.com/therapistrates/archive/headway-widened-its-999-fee-on-october-16-check/)
- [How to build a therapy marketplace (Sharetribe), typical take rates](https://www.sharetribe.com/create/how-to-build-marketplace-for-counseling/)
- [Barna, AI and spiritual authority (May 2026)](https://www.barna.com/research/christians-trust-ai-flourishing-spiritual-authority/)
