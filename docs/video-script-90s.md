# MyVow — 90-second film

**Format:** 90 seconds · single VO track · one master cut, five swappable end-cards
**Runtime target:** 238 words at ~158 wpm
**Sourced from:** `src/lib/ai-about.ts`, `src/lib/safety/`, `src/lib/escrow/`, `src/lib/verification/npi.ts`, `src/lib/coach-marketplace.ts`, `src/lib/pricing.ts`, `src/lib/divisions/registry.ts`, `src/app/ai/(site)/funding/page.tsx`

---

## Master script

| Time | Visual | Voiceover |
|---|---|---|
| **0:00–0:10** | Black. A phone screen is the only light in a dark kitchen. Clock reads 2:04. Thumb hovers, types nothing. | It's two in the morning. A marriage is coming apart in a kitchen somewhere. |
| **0:10–0:22** | Three cards land and dim out: *Counsellor — next opening, 11 days. Church office — opens at nine. Search bar — 4.2 billion results.* | Her counsellor's next opening is in eleven days. The church office opens at nine. The only thing awake is a chatbot that will tell her whatever she wants to hear. |
| **0:22–0:30** | Hard cut to white. Single line of type. | That gap — between the crisis and the care — is where marriages die. Not for want of faith. For want of someone *there*. |
| **0:30–0:38** | MyVow mark. Then the ChatRestore interface, calm, real product. | So we built for the gap. ChatRestore is not a general chatbot with a verse bolted on. |
| **0:38–0:58** | Four gates animate in sequence, numbered 01–04, each snapping shut behind the message. | Every message passes four gates. Deterministic safety rules run **before** the model — danger stops generation cold. Scripture is retrieved and cited, chapter and verse. The answer returns in a fixed shape: confirmed facts, what it refuses to assume, risk level, next steps, a prayer written for her. |
| **0:58–1:06** | The structured response resolves into a flag: ESCALATE. Cut to a verified counsellor profile, badge visible. | And every reply carries an escalation verdict. It is built to hand off — not to hold on. |
| **1:06–1:18** | Split screen, fast: licence check against the registry · escrow ledger releasing on milestone · a moderated room filling with names · a prayer circle · an ambassador setting up chairs in a hall. | Hand off to a counsellor whose licence we checked against the national registry before a single couple could see her — paid from escrow, when the work is done. Around it: moderated rooms, prayer circles, and ambassadors carrying this into their own cities. |
| **1:18–1:30** | Slow pull back from the kitchen window; lights coming on across a street, then a city. | AI will be in that two-a.m. conversation whether or not anyone makes it safe. Someone has to build the one with rules in front of the model, and a human at the end of it. The pipeline is live. The gap is not waiting. |
| **1:30** | Logo. Lockup. Silence. | *(card only)* **MyVow. Restoring homes, one vow at a time.** |

**On-screen text, in order:** `2:04 AM` · `11 days` · `Opens at nine` · `01 Safety · 02 Scripture · 03 Structure · 04 Escalation` · `ESCALATE` · `Licence verified` · `Held in escrow` · `MyVow`

---

## Swappable end-cards (last 6 seconds)

Shoot the master once; recut only the final card and its line.

| Audience | Closing line | Card |
|---|---|---|
| **Member / ChatRestore** | "Start free. Crisis escalation is never behind a paywall." | `Free tier — 200 messages. Start tonight.` |
| **Counsellor** | "We would rather turn away a qualified counsellor than publish one we haven't checked. Apply in fifteen minutes." | `17% flat. No listing fee. Paid on completed milestones.` |
| **Community member** | "No family walks this alone. The rooms are moderated, and the door is open." | `Join The Village.` |
| **Ambassador** | "Represent this where you already have a name. We'll equip you." | `Apply to be an Ambassador.` |
| **Staff / builder** | "Safety over fluency. Shipped over claimed. If that's how you work, we're hiring." | `Build the thing that answers at 2 a.m.` |
| **Investor** | "Pre-seed. The product foundation exists; the round buys the evidence." | `$350K pre-seed · evaluation, safety review, focused launch.` |

---

## Direction notes

- **Read:** one voice, unhurried, close-mic. Never urgent. The content carries the stakes; the delivery must not add to them.
- **Pace:** the only fast cut in the film is 1:06–1:18. Everything else breathes.
- **Music:** single sustained note under the cold open, piano enters at 0:30, out entirely by 1:30. End on silence.
- **Do not dramatise the crisis.** No raised voices, no slammed doors, no re-enacted abuse. The dark kitchen and the clock are enough, and the subject deserves that restraint.
- **Casting:** the hands and the room only. No face until the counsellor profile at 1:00 — the first human face in the film is the help.

## Claims check

Everything in the VO is implemented in the codebase today:

- Four-gate pipeline, deterministic-rules-first — `src/lib/safety/matcher.ts`, `classifier.ts`; crisis path is synchronous and survives a provider outage.
- Ten-field structured response contract — `RESPONSE_SHAPE` in `src/lib/ai-about.ts`.
- Escalation verdict on every turn — `src/lib/ai-about.ts` stage 04.
- NPI verified against the NPPES national registry before listing — `src/lib/verification/npi.ts`.
- Escrow release on completed milestone; 17% flat platform fee — `src/lib/escrow/state.ts`, `src/lib/coach-marketplace.ts`.
- Free tier with full safety pipeline and crisis escalation — `MYVOW_AI_TIERS` in `src/lib/pricing.ts`.
- Case handoff between counsellors, as a client-accepted proposal that never silently moves consent — `src/lib/counselor/case-handoff.ts`.
- Client-released between-sessions notes, sealed at rest, withdrawable, every counsellor read logged append-only — `src/lib/counselor/session-notes.ts`.
- $350K pre-seed — `src/app/ai/(site)/funding/page.tsx`.

**Deliberately absent, because the code says they are not built:** encrypted video, a booking calendar or intake cap, a practice dashboard, a place for a counsellor to keep their *own* clinical records, the eleven roadmap divisions beyond marriage and family (`DIVISIONS` — only `marriage_family` is `LIVE`), and any revenue, download or conversion figure (the funding page marks all of them illustrative).

**On the counsellor end-card.** "Notes arrive because your client sent them" is available as an alternative closing line now that the feature ships. Keep the client as the actor if you use it. The note is released by the member and can be withdrawn by them, so a line like "we send you their case file" would promise a counsellor something the architecture deliberately refuses to do.

**Flag for the founder:** the public homepage carries `2,500+ Couples Counseled`, `95% Success Rate`, `98% Program Completion`, `2500+ Marriages Restored` and `12 Countries Reached` as hard-coded literals in `src/app/(main)/page.tsx`. Nothing in the codebase produces those numbers. They are kept out of this script on purpose — a success rate on camera is the one claim that would be read as a promise. If they are real, they need a source before they go in a film; if they are placeholders, they should come off the homepage.
