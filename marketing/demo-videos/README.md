# MyVow launch demo videos

Three vertical (1080 x 1920, 30 fps) demo videos, each under 50 seconds, built in code with [Remotion](https://www.remotion.dev) and voiced with [F5-TTS](https://github.com/SWivid/F5-TTS). No camera, no editor: change a line in `src/scripts.json`, re-voice, re-render.

| Video | File | For | Where to use it |
| --- | --- | --- | --- |
| ChatRestore: 2 a.m. | `videos/chatrestore.mp4` | A woman in a marriage crisis | ChatRestore landing page, Reels, TikTok, Shorts, app store preview |
| Matrimony+: bring your practice home | `videos/coaches.mp4` | Christian counsellors and coaches | Coach landing page, outreach follow-up on day 3, LinkedIn |
| Membership plans | `videos/plans.mp4` | Free members deciding whether to pay | Pricing section, upgrade emails, WhatsApp |

## What makes each one work

Every video follows the same five beats, the structure short-form video rewards:

1. **Hook in the first two seconds.** A picture and a line the viewer recognises as her own life, before any brand appears.
2. **One problem, named in her words.**
3. **Proof on screen, not claimed.** The verse being checked, the crisis numbers, the fee arithmetic.
4. **One objection answered** (trust, safety or price).
5. **One action**, said and shown.

Rules these scripts keep, and any new script should too:

- Nothing is claimed that the code does not do. The plans video lists only what each plan actually enforces. The coach video says nothing about a booking calendar or video sessions, because they are not built.
- No testimonials, user counts or results until real members give them.
- Crisis numbers shown are the real ones from `src/lib/crisis-lock.ts` (911, 988, 1-800-799-7233).
- Verses are quoted exactly from the World English Bible, the translation ChatRestore checks against.
- The fee example ($100.00 session, $17.00 platform fee, $3.20 card processing, $79.80 to the coach) is the one in the fee terms a coach accepts (`src/lib/coach-marketplace.ts`).

## Video 1. ChatRestore: "2 a.m."

**Viewer:** a wife awake at night, scrolling. **Feeling to reach:** "that is me, tonight." **Action:** start free.

| # | Voice | On screen | Shot and motion |
| --- | --- | --- | --- |
| 1 Hook | "It's 2 a.m. He's not home. And you can't call anyone from church." | A huge clock, 2:07 AM, alone in the dark. The three lines land one by one, on the voice | Near-black frame. Clock tilts up into place. No logo, no phone: nothing that looks like an advert yet |
| 2 | "So you type it." | "No one to call. So you type it." A phone swings in | The phone is a real 3D object with an edge; it turns in from the side. Her message types itself: "My husband didn't come home again. I don't know what to do." |
| 3 | "ChatRestore answers, with Scripture checked word for word against the Bible before you ever see it. No made-up verses." | "Every verse checked. Word for word." | Reply appears, then Psalm 34:18. A green light sweeps across the verse as the voice says "word for word", and the badge turns to "Verified against the World English Bible" |
| 4 | "If you're in danger, it stops and shows you who to call." | "In danger? It stops." | The whole chat is covered by the crisis screen: 911, 988, Domestic Violence Hotline, each button landing in turn |
| 5 | "And when you need a real person, it hands you to a vetted Christian counsellor." | "A real person when you need one." | A white sheet rises from the bottom of the phone: counsellor card, "Licence checked before listing" |
| 6 | "Private. Encrypted. Free to start." | Three large cards, one per word | Phone drops back and dims; each card flies forward from depth on its word |
| 7 Close | "You don't have to carry tonight alone. Start free on ChatRestore." | Logo, the line, a pulsing "Start free" button, chatrestore.myvow.online | Two interlocked wedding rings turn slowly in 3D behind the button |

## Video 2. Coaches: "Bring your practice home"

**Viewer:** a Christian counsellor with a working practice and too many tools. **Feeling to reach:** "they understand my week." **Action:** apply.

| # | Voice | On screen | Shot and motion |
| --- | --- | --- | --- |
| 1 Hook | "You trained to restore marriages. Not to chase invoices, juggle five apps, and pay for a listing that sends you no one." | "You trained to restore marriages. Not to do this:" | Five red cards fly in from depth and wobble at angles: Chasing invoices, Five different apps, Monthly listing fees, Card statements, No referrals |
| 2 | "Matrimony+ puts your whole practice in one place." | One white card: "Matrimony+. One place. One login." | The five red cards collapse into the centre and the single card springs out of them |
| 3 | "Your storefront. Your prices. Your courses." | "It stays yours." Three cards | Each card slides in from alternate sides on its word, with its badge: Licence verified, $120 / session, Course builder |
| 4 | "Clients pay into escrow, and you are paid when the milestone is done." | "Never chase an invoice again." | Three steps light in turn: Client pays, Held in escrow, You are paid. The status pill turns green: "Milestone confirmed. Funds released." |
| 5 | "Between sessions, ChatRestore keeps your couples grounded in Scripture. And it's included." | "Your couples are never left alone." | A phone shows a late-night message and a verified verse (Galatians 6:9). A gold tag lands on "included": "Included with your listing" |
| 6 | "No listing fee. No monthly fee. 17% plus card processing, only when you get paid." | "Listing fee $0. Monthly fee $0." Then a giant 3D "17%" | The 17% turns in space. Underneath, the worked example fills in: $100.00, less $17.00, less $3.20, "You receive $79.80" |
| 7 Close | "Bring your practice home. Apply in fifteen minutes." | Logo, the line, "Apply in 15 minutes", coach.myvow.online/apply | Rings turn behind the button |

## Video 3. Membership plans: "67 cents a day"

**Viewer:** a free member, or a visitor on the pricing section. **Feeling to reach:** "that is less than I thought, and I can start free." **Action:** start free.

| # | Voice | On screen | Shot and motion |
| --- | --- | --- | --- |
| 1 Hook | "One counselling session can cost over $100. Standing for your marriage shouldn't cost that every week." | "$100+" fills the frame, then flips over to "67¢ a day" | One big 3D card flip on "shouldn't". Small print under it: "Covenant Stander, $19.99 a month" |
| 2 | "Start on Basic. It's free. The Village community, daily check-ins, and ChatRestore." | The Basic card, price "Free" | Three plan cards stand in a 3D carousel; Basic is in front. Each feature ticks in as it is spoken |
| 3 | "When you're ready, Covenant Stander gives you the Learning Path and 80 messages every 3 hours, for about 67 cents a day." | Covenant Stander, $19.99 /month | The carousel turns; the plum card comes forward and glows |
| 4 | "Miracle Mirror adds unlimited ChatRestore, and prayer circles that stand with you." | Miracle Mirror, $49.99 /month | The carousel turns again |
| 5 | "Crisis support is free on every plan. Always." | A shield, "Crisis support is free on every plan. Always." | The cards fall away; the shield turns in 3D |
| 6 Close | "Start free today at myvow.online." | Logo, "Invest in your covenant.", "Start free today", myvow.online | Rings turn behind the button |

## Make a new video, or change one

Everything a video says lives in `src/scripts.json`: one entry per scene, with `say` (what the voice reads; spell brand names the way they sound, "Chat Restore", "My Vow") and `caption` (what the burned-in captions show). Scene lengths follow the voice automatically.

```bash
cd marketing/demo-videos
npm install
```

Voice the script (needs Python 3.10+ and ffmpeg; the first run downloads the F5-TTS model, about 1.4 GB, from Hugging Face):

```bash
python -m venv .venv && . .venv/bin/activate && pip install f5-tts
```

```bash
python tts/generate_voice.py            # all three, or name one: chatrestore
```

Preview and edit live in the browser:

```bash
npm run studio
```

Render to `out/<name>.mp4`:

```bash
npm run render                          # all three, or: npm run render -- plans
```

Notes:

- The voice is F5-TTS's bundled English reference voice. To use your own, record 8 to 12 clean seconds, then set `REF_AUDIO` and `REF_TEXT` in `tts/generate_voice.py`. Only clone a voice you have permission to use.
- Voicing on a CPU takes about a minute and a half per line. A GPU is far faster.
- The rings are WebGL. Rendering uses software GL by default so it works on any machine; on a machine with a GPU, `REMOTION_GL=angle npm run render` is faster.
- The background pad (`public/audio/pad.mp3`) is generated with ffmpeg, so there is no music licence to clear. Replace the file to use your own track.
- To cut a 16:9 or square version, change `WIDTH` and `HEIGHT` in `src/timeline.ts` and adjust the layout offsets in the scene files.
- Remotion is free for individuals and companies of up to three people; larger companies need a [company licence](https://www.remotion.dev/license).
