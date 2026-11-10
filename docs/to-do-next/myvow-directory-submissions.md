# MyVow — 150 Directories and How to Submit to Them

**Dated:** 9 November 2026 · **Status:** Working draft — a queue, not yet started

The get-found checklist asks for 10 directories. This is the full list of 150 worth considering, grouped by what each one does for MyVow, with a priority so the first 10 are obvious. Directory listings do two jobs: they are citations that tell Google and answer engines MyVow is a real organisation, and some of them send real visitors. Most of the value is in the first 25; the long tail is cheap consistency, not rankings.

**Priority key:** **P0** do this week · **P1** this month · **P2** this quarter · **P3** when there is time · **HOLD** blocked by a rule below · **LATER** needs something we do not have yet · **SKIP** listed so nobody wastes time on it · **AUTO** happens without a submission · **REF** a reference list, not a listing.

Directories change hands, change prices and shut down. **Open each one and confirm it is live and still free before submitting** — prices in the table are what was published, not a quote.

## The first 10 (the checklist box)

1. Google Search Console — verify and submit `/sitemap.xml` and `/blog/sitemap.xml`
2. Bing Webmaster Tools — import from Search Console
3. IndexNow — `npm run seo:indexnow` (added in this change)
4. faith.tools
5. There's An AI For That
6. Product Hunt (also lists ChatRestore in the AI category)
7. LinkedIn company page
8. Crunchbase
9. AlternativeTo
10. YouTube channel

## Three rules before anything is submitted

1. **No map listings at the registered-agent address.** 8 The Green, STE A, Dover is a registered-agent address. Google Business Profile, Bing Places, Apple Business Connect, Foursquare and Nextdoor all suspend listings at virtual offices, and a suspension is harder to undo than never listing. Those rows are **HOLD** until there is a staffed location or a service-area setup with a real address that stays hidden.
2. **One identical listing everywhere.** Same name, same description, same URL, same email, every time (the listing pack below). Inconsistent name-address-phone data is the most common reason citations do nothing.
3. **No paid blast services, no written reviews.** "Submit to 500 directories for $49" services post to spam networks Google discounts or penalises. Reviews on G2, Capterra, Trustpilot and the app stores come only from real members and counsellors, asked after a real purchase or session — never written by us, never paid for.

## The listing pack (build once, reuse 150 times)

Keep this in one file and copy from it, so every listing matches:

| Field | Value |
|---|---|
| Name | MyVow |
| Legal name (only where asked) | MyVow Global Tech Corporation (Delaware Public Benefit Corporation) |
| URL | https://myvow.online/?utm_source=<directory>&utm_medium=directory |
| Email | the support address in `src/lib/company.ts` |
| Phone | the number in `src/lib/company.ts` |
| Category | Primary: Christian counselling / relationship coaching. Secondary: faith app, AI companion, church software |
| Tagline (60 chars) | Scripture-anchored help to restore your marriage |
| Short description (160 chars) | The homepage meta description in `src/app/(main)/page.tsx` — already written to 156 characters |
| Long description (750 chars) | What MyVow is, who it serves (women, counsellors, churches), the four features, and that ChatRestore is an AI companion, not a therapist |
| Logo | `public/icons/logo-512.png` (square) |
| Banner | `/opengraph-image` (1200 × 630, generated — added in this change) |
| Screenshots | 4–6 of the public pages and the ChatRestore welcome screen. No member data, ever |
| Founded / team size | Leave blank unless the field is required. `company.ts` deliberately makes no staffing claims |

## Step by step — manual submission (most directories)

1. Open the directory, confirm it is live and what it costs today.
2. Create the account with a shared team mailbox, not a personal one, so the listing survives staff changes.
3. Paste from the listing pack. Use the directory's own name in the `utm_source` so Search Console and analytics show which listings send traffic.
4. Upload the logo and banner; add screenshots where allowed.
5. Verify ownership if asked (email link, meta tag, or a DNS record — never install a third-party script for this).
6. Record it in the tracker: directory, date submitted, login owner, live URL once approved, and whether the link is `nofollow`.
7. Check back in 14 days. Approved → record the live URL. Rejected → note why, fix, resubmit once.

## Step by step — what can be automated

- **Search engines (automatic):** Set `INDEXNOW_KEY` in the environment and run `npm run seo:indexnow`. It reads both live sitemaps and submits every URL to the IndexNow endpoint, which shares them with Bing, Yandex, Seznam and Naver. The production deploy job runs it after every successful release.
- **Search Console verification (one-time):** Set `GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION` to the codes each tool gives you; the meta tags render on every page from the root layout.
- **Podcast directories (automatic after the first one):** Host the video/podcast series on one host that publishes an RSS feed; submitting that feed once to Apple, Spotify, Amazon and Podcast Index makes the rest (Pocket Casts, Overcast, Castbox, Player FM, Listen Notes) pick it up on their own.
- **Small citation sites (automatic):** A free Data Axle listing feeds dozens of the smaller business directories in group F without submitting to each one.
- **Form-filling with a browser assistant (semi-automatic):** Claude in Chrome can open a directory, fill the form from the listing pack and stop before the final "Submit" for a person to check and press. Account creation, CAPTCHAs, payments and ownership verification stay manual — they must be done by a person.
- **Not automatable, on purpose:** reviews, Reddit and Quora answers, journalist pitches. These only work when a person writes them.

## All 150

### A. Search engines, webmaster tools and maps (10)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 1 | Google Search Console | search.google.com/search-console | Account + DNS verify, submit both sitemaps | Free | P0 | Use the GOOGLE_SITE_VERIFICATION env var this PR adds, or a DNS TXT record |
| 2 | Bing Webmaster Tools | bing.com/webmasters | Import from Search Console in one click | Free | P0 | Also feeds DuckDuckGo, Yahoo, Ecosia and ChatGPT search |
| 3 | IndexNow | indexnow.org | AUTO — npm run seo:indexnow | Free | P0 | Pings Bing, Yandex, Seznam, Naver at once; set INDEXNOW_KEY |
| 4 | Yandex Webmaster | webmaster.yandex.com | Account + meta tag (YANDEX_VERIFICATION) | Free | P2 | IndexNow already covers new URLs |
| 5 | Naver Search Advisor | searchadvisor.naver.com | Account + meta tag | Free | P3 | Korean diaspora churches only |
| 6 | Google Business Profile | business.google.com | Manual, postcard/video verify | Free | HOLD | Not at the Dover registered-agent address — Google suspends virtual-office listings. Only as a service-area business once there is a real staffed location |
| 7 | Bing Places | bingplaces.com | Import from Google Business Profile | Free | HOLD | Same address rule as Google |
| 8 | Apple Business Connect | businessconnect.apple.com | Manual | Free | HOLD | Same address rule |
| 9 | Brave Search | search.brave.com | No submission; crawls from links | Free | AUTO | Nothing to do once robots allows it (it does) |
| 10 | Wikidata | wikidata.org | Manual item with sources | Free | LATER | Only once independent press coverage exists to cite; an unsourced item is deleted |

### B. Christian and faith directories (20)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 11 | faith.tools | faith.tools | Form — submit the app | Free | P0 | Directory of Christian apps; ChatRestore and the journal fit |
| 12 | Finish The Race Trusted Christian Directory | finishtherace.com | Application form | Check | P1 | Has a separate ministries and nonprofits section |
| 13 | The Shepherd's Guide | shepherdsguide.com | Form / regional rep | Paid | P3 | Print-led; only if a city campaign runs |
| 14 | Christian Counselor Directory | christiancounselordirectory.com | Per-coach listing | Paid per coach | P1 | List MyVow coaches with a link back to their MyVow profile |
| 15 | AACC member directory | aacc.net | Member coaches only | Membership | P2 | Coaches who are AACC members link their MyVow profile |
| 16 | Focus on the Family Christian Counselors Network | focusonthefamily.com | Application by licensed counsellors | Free | P2 | Licensed coaches only; strict vetting |
| 17 | Marriage Friendly Therapists | marriagefriendlytherapists.com | Per-therapist application | Paid | P2 | Licensed MFTs on MyVow |
| 18 | CCEF counselor list | ccef.org | By referral | n/a | SKIP | Biblical-counselling network; playbook says not first call |
| 19 | Orthodox Christian mental health directory | assemblyofbishops.org | By application | Free | P3 | Only for Orthodox coaches |
| 20 | Christian Business Directory (CBD) | christianbusinessdirectory.com | Form | Freemium | P2 | Check it is still active before paying |
| 21 | Christian Chamber of Commerce (local) | varies by city | Membership | Paid | P3 | Pick one city with a pilot church |
| 22 | Kingdom Advisors directory | kingdomadvisors.com | Member only | n/a | SKIP | Financial advisers; only if a money-in-marriage coach is a member |
| 23 | ChurchFinder | churchfinder.com | Church listing | Free | P3 | For partner churches, not MyVow itself |
| 24 | Church Leaders resource listings | churchleaders.com | Pitch an article | Free | P1 | Guest article for the church playbook pillar |
| 25 | Crosswalk / Salem Web Network | crosswalk.com | Contributor pitch | Free | P2 | Guest articles, not a listing |
| 26 | Christian Podcast Community | christianpodcastcommunity.org | Member listing | Free | P2 | Once the video series becomes a podcast |
| 27 | Christian App Store lists (Bible Gateway Plus partners) | biblegateway.com | Partnership enquiry | n/a | LATER | After the Scripture Vault has users |
| 28 | The Local Church directory (Canada) | thelocalchurch.ca | Business listing form | Free | P3 | Canadian churches |
| 29 | Gloo platform marketplace | gloo.us | Partner application | Check | P1 | Church-tech marketplace; strongest fit for the church sale |
| 30 | Pure Desire / betrayal-trauma resource lists | puredesire.org | Partnership enquiry | n/a | P2 | Resource-page link for the betrayal-trauma hub |

### C. Counselling, therapy and coaching directories (15)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 31 | Psychology Today | psychologytoday.com | Per-clinician listing, Christian filter | Paid per clinician | P1 | Licensed coaches add their MyVow booking link |
| 32 | Mental Health Match | mentalhealthmatch.com | Per-clinician | Freemium | P2 | Christian counselling category exists |
| 33 | GoodTherapy | goodtherapy.org | Per-clinician | Paid | P3 |  |
| 34 | TherapyDen | therapyden.com | Per-clinician | Free | P2 | Free, inclusive, faith filter |
| 35 | Zencare | zencare.co | Vetted per-clinician | Paid | P3 |  |
| 36 | Inclusive Therapists | inclusivetherapists.com | Per-clinician | Paid | P3 | Black and diaspora clients |
| 37 | Therapy for Black Girls | therapyforblackgirls.com | Per-clinician | Paid | P1 | Matches the playbook's first segment |
| 38 | Open Path Collective | openpathcollective.org | Per-clinician sliding scale | Paid | P2 | For coaches offering low-cost sessions |
| 39 | Noomii (coach directory) | noomii.com | Per-coach | Freemium | P2 | Non-licensed coaches |
| 40 | Life Coach Directory | lifecoach-directory.com | Per-coach | Paid | P3 | UK-led |
| 41 | International Coaching Federation finder | coachingfederation.org | ICF-credentialed coaches | Membership | P2 |  |
| 42 | Christian Coaches Network International | christiancoaches.com | Member coaches | Membership | P2 |  |
| 43 | TherapyTribe | therapytribe.com | Per-clinician | Freemium | P3 |  |
| 44 | Healthgrades / Zocdoc | healthgrades.com | Licensed providers only | Varies | SKIP | Medical listings; wrong for coaching |
| 45 | Counselling Directory (UK) | counselling-directory.org.uk | Per-counsellor | Paid | P3 | Only for UK coaches |

### D. AI tool directories — for ChatRestore (25)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 46 | There's An AI For That | theresanaiforthat.com | Form | Paid fast-track | P0 | Largest AI directory; category Bible / faith |
| 47 | Futurepedia | futurepedia.io | Form | Paid | P1 |  |
| 48 | Futuretools | futuretools.io | Form | Free | P1 | Curated; may decline |
| 49 | Toolify | toolify.ai | Form | Freemium | P1 |  |
| 50 | TopAI.tools | topai.tools | Form | Free | P1 |  |
| 51 | Toolpilot | toolpilot.ai | Form | Free | P2 |  |
| 52 | AItoolnet | aitoolnet.com | Form | Free | P2 |  |
| 53 | Easy With AI | easywithai.com | Form | Freemium | P2 |  |
| 54 | Insidr AI directory | insidr.ai | Form | Free | P3 |  |
| 55 | AItools.fyi | aitools.fyi | Form | Free | P2 |  |
| 56 | Aixploria | aixploria.com | Form | Free | P2 | French + English |
| 57 | Dang.ai | dang.ai | Form | Free | P2 |  |
| 58 | SaaS AI Tools | saasaitools.com | Form | Free | P3 |  |
| 59 | AI Top Tools | aitoptools.com | Form | Freemium | P3 |  |
| 60 | AIcyclopedia | aicyclopedia.com | Form | Free | P3 |  |
| 61 | Supertools (The Rundown) | rundown.ai/tools | Form | Free | P2 | Newsletter reach |
| 62 | AI Scout | aiscout.net | Form | Free | P3 |  |
| 63 | OpenFuture | openfuture.ai | Form | Free | P3 |  |
| 64 | AI Valley | aivalley.ai | Form | Free | P3 |  |
| 65 | TechShark | techshark.io | Form | Free | P3 |  |
| 66 | AIDirectory.com | aidirectory.com | Form, reviewed | Free | P2 |  |
| 67 | PoweredByAI | poweredbyai.app | Form | Free | P3 |  |
| 68 | Product Hunt AI category | producthunt.com | Covered by the launch in E | Free | P0 | One launch, two listings |
| 69 | GPT Store (custom GPT pointing to MyVow) | chatgpt.com/gpts | Build a GPT | Free | P2 | Must not imitate ChatRestore's safety layer — link out to it |
| 70 | Hugging Face Space (demo) | huggingface.co/spaces | Repo push | Free | LATER | Only once the stage-03 adapter can be public |

### E. Startup, launch and software review sites (25)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 71 | Product Hunt | producthunt.com | Scheduled launch, 12:01 PT | Free | P0 | Prepare gallery, maker comment, first 50 supporters |
| 72 | BetaList | betalist.com | Form | Free / paid skip queue | P1 |  |
| 73 | Hacker News — Show HN | news.ycombinator.com | Post | Free | P2 | Only with a technical angle (the RLS / PHI work) |
| 74 | Indie Hackers | indiehackers.com | Product page + post | Free | P1 |  |
| 75 | SaaSHub | saashub.com | Form | Free | P1 |  |
| 76 | AlternativeTo | alternativeto.net | Form | Free | P1 | List as alternative to Hallow, Glorify, BetterHelp, Faithful Counseling |
| 77 | Uneed | uneed.best | Queue | Free / paid | P2 |  |
| 78 | Peerlist Launchpad | peerlist.io | Weekly launch | Free | P2 |  |
| 79 | Fazier | fazier.com | Launch | Free | P2 |  |
| 80 | Microlaunch | microlaunch.net | Launch | Free | P2 |  |
| 81 | Launching Next | launchingnext.com | Form | Free | P3 |  |
| 82 | StartupBase | startupbase.io | Form | Free | P3 |  |
| 83 | Startup Stash | startupstash.com | Form | Free | P3 |  |
| 84 | Crunchbase | crunchbase.com | Organisation profile | Free | P1 | Investors and journalists look here first |
| 85 | Wellfound (AngelList) | wellfound.com | Company profile | Free | P2 | Hiring + credibility |
| 86 | F6S | f6s.com | Company profile | Free | P3 | Accelerator applications |
| 87 | G2 | g2.com | Seller profile | Free | P2 | Needs real reviews — ask counsellors, never write them |
| 88 | Capterra | capterra.com | Vendor listing | Free / PPC | P2 | Category: church management / practice management |
| 89 | GetApp | getapp.com | Same Gartner account as Capterra | Free | P3 |  |
| 90 | Software Advice | softwareadvice.com | Same Gartner account | Free | P3 |  |
| 91 | SourceForge | sourceforge.net | Software listing | Free | P3 |  |
| 92 | Trustpilot | trustpilot.com | Business profile | Free | P1 | Invite real members after purchase only |
| 93 | TrustRadius | trustradius.com | Vendor profile | Free | P3 |  |
| 94 | StackShare | stackshare.io | Stack profile | Free | P3 | Developer hiring |
| 95 | Launch Directories (meta-list) | launchdirectories.com | Reference only | Free | REF | Use to find more; do not pay for blast services |

### F. Business citations — name, address, phone (20)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 96 | LinkedIn company page | linkedin.com | Manual | Free | P0 | Same name and description as everywhere else |
| 97 | Facebook page | facebook.com | Manual | Free | P0 |  |
| 98 | Better Business Bureau | bbb.org | Business profile | Free / accreditation paid | P1 |  |
| 99 | Dun & Bradstreet D-U-N-S | dnb.com | Free D-U-N-S request | Free | P1 | Needed for Apple developer org account anyway |
| 100 | Yellow Pages (YP.com) | yp.com | Claim/add | Free | P2 |  |
| 101 | Manta | manta.com | Add business | Free | P2 |  |
| 102 | Hotfrog | hotfrog.com | Add business | Free | P3 |  |
| 103 | Foursquare | foursquare.com | Add place | Free | HOLD | Location-based; same address rule as Google |
| 104 | ChamberofCommerce.com | chamberofcommerce.com | Add business | Free | P3 |  |
| 105 | Brownbook | brownbook.net | Add business | Free | P3 |  |
| 106 | Cylex | cylex.us.com | Add business | Free | P3 |  |
| 107 | EZlocal | ezlocal.com | Add business | Free | P3 |  |
| 108 | MerchantCircle | merchantcircle.com | Add business | Free | P3 |  |
| 109 | Alignable | alignable.com | Business profile | Free | P3 |  |
| 110 | Data Axle | data-axle.com | Data-aggregator listing | Free | P2 | Feeds dozens of smaller directories automatically |
| 111 | Neustar Localeze | neustarlocaleze.biz | Data-aggregator listing | Paid | P3 |  |
| 112 | OpenCorporates | opencorporates.com | Automatic from Delaware filing | Free | AUTO | Check it shows MyVow Global Tech Corporation |
| 113 | Bizapedia | bizapedia.com | Automatic from filing | Free | AUTO | Check accuracy |
| 114 | Delaware PBC listings (B Lab / Benefit Corp) | bcorporation.net | Certification is separate and long | Paid | LATER | Being a PBC is not B Corp certification — do not claim it |
| 115 | Nextdoor business page | nextdoor.com | Claim page | Free | HOLD | Neighbourhood-based; needs a real locality |

### G. Podcast and video platforms — for the video series (15)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 116 | YouTube channel | youtube.com | Channel + upload | Free | P0 | Every question in the keywords doc becomes a video here first |
| 117 | Apple Podcasts | podcastsconnect.apple.com | RSS submit | Free | P1 |  |
| 118 | Spotify for Creators | creators.spotify.com | Host or RSS submit | Free | P1 | Also accepts video episodes |
| 119 | Amazon Music / Audible podcasts | podcasters.amazon.com | RSS submit | Free | P2 |  |
| 120 | iHeartRadio | iheart.com | RSS submit | Free | P3 |  |
| 121 | Podcast Index | podcastindex.org | RSS submit | Free | P2 | Feeds many modern apps |
| 122 | Pocket Casts | pocketcasts.com | RSS submit | Free | P3 |  |
| 123 | Castbox | castbox.fm | RSS submit | Free | P3 |  |
| 124 | Podchaser | podchaser.com | Claim show | Free | P2 | Credits and guest pages rank well |
| 125 | Goodpods | goodpods.com | Claim show | Free | P3 |  |
| 126 | Player FM | player.fm | RSS submit | Free | P3 |  |
| 127 | Listen Notes | listennotes.com | RSS submit | Free | P3 |  |
| 128 | Deezer | deezer.com | RSS submit | Free | P3 |  |
| 129 | TuneIn | tunein.com | Form | Free | P3 |  |
| 130 | TikTok and Instagram Reels | tiktok.com | Account | Free | P1 | Short cuts of each YouTube answer |

### H. App stores — MyVow is a PWA (10)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 131 | Google Play (Trusted Web Activity) | play.google.com/console | Package the PWA with Bubblewrap | $25 once | P1 | Health-adjacent apps need the health declaration form |
| 132 | Apple App Store | developer.apple.com | Native wrapper (Capacitor) | $99 / year | P2 | Needs D-U-N-S for an organisation account; guideline 4.2 rejects thin web wrappers |
| 133 | Microsoft Store | partner.microsoft.com | PWABuilder package | Free for individuals / org fee | P2 |  |
| 134 | Samsung Galaxy Store | seller.samsungapps.com | APK from the TWA build | Free | P3 |  |
| 135 | Amazon Appstore | developer.amazon.com | APK from the TWA build | Free | P3 |  |
| 136 | Huawei AppGallery | developer.huawei.com | APK | Free | P3 | African Android share |
| 137 | PWABuilder gallery | pwabuilder.com | Score the manifest | Free | P2 | Also tells us what the manifest is missing |
| 138 | Appscope | appsco.pe | Form | Free | P3 | PWA directory |
| 139 | Progressier PWA directory | progressier.com | Form | Free | P3 |  |
| 140 | F-Droid | f-droid.org | Open-source only | Free | SKIP | MyVow is not open source |

### I. Content, Q&A and social profiles (10)

| # | Directory | Where | How to submit | Cost | Priority | Note |
|---|---|---|---|---|---|---|
| 141 | Medium publication | medium.com | Republish with canonical link to myvow.online | Free | P2 | Always set the canonical, or Medium outranks us with our own article |
| 142 | Substack | substack.com | Newsletter + notes | Free | P2 |  |
| 143 | Quora (MyVow Space + answers) | quora.com | Answer the 50 questions, link where it genuinely helps | Free | P1 | Answers rank on Google for years |
| 144 | Reddit | reddit.com | Brand profile; answer in r/Christianity, r/Marriage only where rules allow | Free | P2 | Never post in support subreddits as a brand — playbook rule |
| 145 | Pinterest business | business.pinterest.com | Pin every article image | Free | P1 | Scripture and prayer graphics do very well |
| 146 | Flipboard | flipboard.com | Magazine of our articles | Free | P3 |  |
| 147 | X (Twitter) | x.com | Account | Free | P2 |  |
| 148 | Threads / Instagram | threads.net | Account | Free | P2 |  |
| 149 | Bluesky | bsky.app | Account | Free | P3 |  |
| 150 | Qwoted / Featured.com | qwoted.com | Answer journalist requests | Free tier | P1 | Earned press links — the strongest backlink in this list |

## First thing to do

Build the listing pack, then do the P0 rows in group A and the first 10 above in one sitting — about two hours. Everything in group A except IndexNow needs a person to verify ownership.

## Sources

- [faith.tools — Christian app directory](https://faith.tools/app/crossgrid)
- [Finish The Race — apply for a directory listing](https://finishtherace.com/?p=59171)
- [Christian Counselor Directory](https://christiancounselordirectory.com)
- [Where to list your AI tool in 2026 — Vantaige](https://vantaige.io/blog/where-to-list-your-ai-tool-2026)
- [Free AI tool directories — Lilach Bullock](https://www.lilachbullock.com/free-ai-tool-directories-to-submit-your-tool/)
- [Product Hunt alternatives — LaunchList](https://blog.getlaunchlist.com/blog/product-hunt-alternatives)
- [I checked 100 startup launch directories — DEV Community](https://dev.to/_41cda9e439997374d9a9f/i-manually-checked-100-startup-launch-directories-here-are-16-free-ones-to-start-with-1mgg)
