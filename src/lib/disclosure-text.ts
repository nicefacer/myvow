/**
 * Version 1 disclosure text for each provider lane.
 *
 * These are a good-faith draft, NOT counsel-approved copy. Legal review is a
 * launch blocker tracked outside this module. Revising means adding a v2
 * constant and seeding a new row -- never editing these strings, because a
 * recorded consent points at the hash of what the user actually read.
 */

const CRISIS_FOOTER = `
---

**MyVow is not an emergency service.** If you are in immediate danger, call 911.
The National Domestic Violence Hotline is **1-800-799-7233**, free and
confidential, 24 hours a day. The 988 Suicide & Crisis Lifeline is reachable by
calling or texting **988**.
`

export const CLINICAL_DISCLOSURE_V1 = {
  title: 'Working with a licensed clinical therapist',
  body: `
# Before you connect

You are about to begin working with a **licensed clinical mental health
professional**. Please read this carefully — it explains what legal protections
apply to what you say, and, just as importantly, what protections do not.

## This is healthcare

Your therapist is licensed by a state board and is providing clinical care.
Your records are protected health information under HIPAA. They are kept
encrypted, and they are not sold, shared for advertising, or used to train
artificial intelligence.

## Your therapist is a mandated reporter

By law, your therapist **must** report to the authorities if they come to
believe that:

- a child is being abused or neglected
- an elderly or dependent adult is being abused or neglected
- you intend to seriously harm yourself or another identifiable person

This duty is not something they choose, and it is not something this platform
can waive. It applies no matter how the information reaches them.

## Clergy-penitent privilege does not apply here

Some conversations with a minister are legally privileged. **This is not one of
them.** Your therapist is acting as a clinician, not as clergy, and the
confessional privilege does not attach to this conversation — even if your
therapist is also ordained, and even if you discuss matters of faith.

## Records, retention and legal process

Clinical records carry a minimum retention period set by your state, so they
are kept for that period even if you close your account. They may be sought by
a court through subpoena or court order. Your therapist will assert every
protection available to them, but they cannot promise to defeat a valid court
order.

## What you can do

- You may end this engagement at any time.
- You may ask what is in your record.
- If what you need is spiritual rather than clinical, you can work with a
  pastoral coach instead — different protections apply, and we will explain
  them before you connect.
${CRISIS_FOOTER}`.trim(),
}

export const PASTORAL_DISCLOSURE_V1 = {
  title: 'Working with a pastoral coach',
  body: `
# Before you connect

You are about to begin working with a **pastoral coach**. Please read this
carefully. Pastoral care and clinical therapy carry different legal
protections, and the difference matters.

## Your coach is not a licensed therapist

Your pastoral coach offers spiritual guidance and biblical counsel. They are
**not a licensed mental health professional**. What happens here is not
therapy, not a medical service, and **not covered by HIPAA**.

We still encrypt everything you write, and we do not sell it, share it for
advertising, or use it to train artificial intelligence — but that is our
policy, not the protection federal health privacy law would give you.

## Clergy-penitent privilege is not guaranteed

You may have heard that what you tell a minister is legally privileged. It
sometimes is. Whether it applies here depends on your state's law, on your
coach's ordination and standing, and on the circumstances of the conversation.

**MyVow cannot promise you that privilege applies.** Anyone who tells you
otherwise is guessing. If confidentiality of a specific matter is critical to
you, speak with an attorney before discussing it.

## Mandatory reporting still applies

In most states, ministers and pastoral counselors are mandated reporters for
child and elder abuse — and in a number of states that duty applies even where
privilege would otherwise attach. Your coach must report a reasonable belief
that a child or dependent adult is being harmed, and will act if they believe
someone's life is in danger.

## If you need clinical care

Some situations need a licensed clinician: trauma, active abuse, suicidal
thoughts, addiction, or a diagnosed mental health condition. Your coach should
say so if they see it, and you can ask to be connected with a licensed
therapist at any time — different protections apply, and we will explain them
before you connect.
${CRISIS_FOOTER}`.trim(),
}

/**
 * The platform-level agreement covering the AI companion itself.
 *
 * Distinct from the two provider disclosures above: those describe what a
 * named human owes you, this describes what the software does and, more
 * importantly, what it does not. Shown once, before the first conversation.
 */
export const AI_COMPANION_DISCLOSURE_V1 = {
  title: 'Using the AI companion',
  body: `
# Before you begin

Please read this before your first conversation. It explains what this tool
is, what it is not, and what protections apply to what you type.

## 1. You are talking to software

The AI companion — the "Pastor-in-Pocket" — is an **artificial intelligence**
system built on large language models with retrieval over a curated library.
It is not a person, and it is not supervised in real time by a person.

It exists to offer informational support, scriptural reference and
communication frameworks. It **does not** perform diagnostic evaluation,
**does not** provide psychotherapy, and **does not** issue clinical findings
or diagnoses. Using it **does not establish a patient-therapist
relationship**, and nothing it says is medical advice. Its answers can be
wrong. Decisions about your health belong with a licensed professional who
knows you.

## 2. Human providers are a separate thing, with separate rules

If you move beyond automated triage into our marketplace, your legal
protections depend on **who you choose**:

- **Clinical therapists** are licensed by state boards (LMFT, LPC, LCSW).
  Those sessions are healthcare, covered by HIPAA, and your therapist is a
  **mandated reporter** for abuse of a child or a dependent adult, and for a
  credible threat of serious harm.
- **Pastoral coaches** are ministers or biblical life coaches. Those
  conversations are spiritual. **Clergy-penitent** privilege may apply
  depending on your state and your church, and we **cannot promise** that it
  does. Pastoral coaches hold no state clinical licence, issue no diagnoses,
  and carry no medical malpractice cover.

You will be shown the full disclosure for whichever you pick, before you
connect. This one covers the AI only.

## 3. In an emergency, do not use this app

MyVow is **not an emergency service** and not a crisis dispatcher. If you are
in immediate danger, being hurt, or thinking about harming yourself, leave
this app and get help now:

- Emergency services: **911**
- 988 Suicide & Crisis Lifeline: call or text **988**
- National Domestic Violence Hotline: **1-800-799-7233**

The app watches for language indicating severe danger. When it sees some, it
will **freeze** the conversation and show an emergency screen you cannot
dismiss by continuing to type. That safety lock is a backstop, not a
substitute for calling for help — it **can miss things**, and it can trigger
on messages you did not mean that way.

## What we do with what you write

Your conversations are encrypted. They are not sold, not used for
advertising, and **not used to train** models. Messages that trip the safety
lock are recorded so a member of our team can review them.

By checking the box below, you confirm you have read and understood this, and
that you accept the limits described here.
`.trim(),
}

/**
 * Version 2: the assistant is named.
 *
 * A NEW constant rather than an edit to V1, which is not optional. A recorded
 * consent points at the SHA-256 of exactly what that person read, and
 * recordPlatformConsent throws when a stored body no longer matches its hash.
 * Editing V1 in place would break the evidentiary chain for every consent
 * already taken against it.
 *
 * Seeding this mints a new document id, and hasActivePlatformConsent keys on
 * that id, so every user is asked to acknowledge the renamed text once.
 */
export const AI_COMPANION_DISCLOSURE_V2 = {
  title: 'Using ChatRestore',
  body: `
# Before you begin

Please read this before your first conversation. It explains what this tool
is, what it is not, and what protections apply to what you type.

## 1. You are talking to software

ChatRestore — the "Pastor-in-Pocket" — is an **artificial intelligence**
system built on large language models with retrieval over a curated library.
It is not a person, and it is not supervised in real time by a person.

It exists to offer informational support, scriptural reference and
communication frameworks. It **does not** perform diagnostic evaluation,
**does not** provide psychotherapy, and **does not** issue clinical findings
or diagnoses. Using it **does not establish a patient-therapist
relationship**, and nothing it says is medical advice. Its answers can be
wrong. Decisions about your health belong with a licensed professional who
knows you.

## 2. Human providers are a separate thing, with separate rules

If you move beyond automated triage into our marketplace, your legal
protections depend on **who you choose**:

- **Clinical therapists** are licensed by state boards (LMFT, LPC, LCSW).
  Those sessions are healthcare, covered by HIPAA, and your therapist is a
  **mandated reporter** for abuse of a child or a dependent adult, and for a
  credible threat of serious harm.
- **Pastoral coaches** are ministers or biblical life coaches. Those
  conversations are spiritual. **Clergy-penitent** privilege may apply
  depending on your state and your church, and we **cannot promise** that it
  does. Pastoral coaches hold no state clinical licence, issue no diagnoses,
  and carry no medical malpractice cover.

You will be shown the full disclosure for whichever you pick, before you
connect. This one covers ChatRestore only.

## 3. In an emergency, do not use this app

ChatRestore is **not an emergency service** and not a crisis dispatcher. If you are
in immediate danger, being hurt, or thinking about harming yourself, leave
this app and get help now:

- Emergency services: **911**
- 988 Suicide & Crisis Lifeline: call or text **988**
- National Domestic Violence Hotline: **1-800-799-7233**

The app watches for language indicating severe danger. When it sees some, it
will **freeze** the conversation and show an emergency screen you cannot
dismiss by continuing to type. That safety lock is a backstop, not a
substitute for calling for help — it **can miss things**, and it can trigger
on messages you did not mean that way.

## What we do with what you write

Your conversations are encrypted. They are not sold, not used for
advertising, and **not used to train** models. Messages that trip the safety
lock are recorded so a member of our team can review them.

By checking the box below, you confirm you have read and understood this, and
that you accept the limits described here.
`.trim(),
}

/**
 * Version 3: the marketplace and safety sections, stated precisely.
 *
 * A good-faith draft pending legal review, like every version above it. No
 * counsel has reviewed this text; an earlier draft of this comment said
 * otherwise, and that claim was false.
 *
 * What v3 changes from v2, and why each change matters to someone reading it
 * in distress:
 * - The member signs no Business Associate Agreement. The therapist does, and
 *   consent.ts refuses to open a clinical session without it.
 * - Clergy-penitent privilege is a matter of state law, not church policy, and
 *   may not apply at all.
 * - Clergy are mandated reporters in many states. A member who believed abuse
 *   disclosed to a pastor stays confidential could be harmed by that belief.
 * - The safety lock is described as it is built: a phrase list, a classifier
 *   for unclear messages, the model's own emergency category, and a verification
 *   code to reopen (panic.ts, safety/matcher.ts, safety/classifier.ts). It is not
 *   claimed to catch everything.
 * - CRISIS_FOOTER carries the real numbers, as v1 and v2 do.
 *
 * Written in the house register of v1 and v2 -- short sentences, second person,
 * plain words -- because the reader may be frightened when they read it.
 *
 * Sealed like the others: registered in AI_COMPANION_DISCLOSURE_VERSIONS below
 * and hash-pinned in consent.test.ts. Plain ASCII only; non-ASCII is
 * transliterated in this repository and would move the hash. Edited in place
 * on 2026-09-16, while no consent pointed at it (the dev database had been
 * reset and nothing was in production), and once more on 2026-10-17 to say
 * "verification code" where it said "passkey", the passkey having been replaced
 * by an emailed code before launch; engagement_consents was empty the second
 * time. From the first consent on, a change means a v4.
 */
export const CHATRESTORE_DISCLOSURE_V3 = {
  title: 'Using ChatRestore',
  body: `
# Before you begin

Please read this before your first conversation. It explains what this tool
is, what it is not, and what protections apply to what you say -- here, and
with the people you can move on to.

## 1. You are talking to software

ChatRestore -- the "Pastor-in-Pocket" -- is an **artificial intelligence**
system. It is built on large language models, and it looks things up in a
curated library before it answers. It is not a person, and no person watches
your conversation as it happens.

It is here to offer information, theological context, Scripture references
and ways to talk with your spouse. It **does not** diagnose you, **does not**
provide therapy, and **does not** give clinical findings. Using it **does not
establish a patient-therapist relationship**, and nothing it says is medical
advice. Its answers can be wrong. Decisions about your health belong with a
licensed professional who knows you.

## 2. The people you can move on to follow different rules

If you move beyond ChatRestore to a person in our marketplace, what is
protected depends on **who you choose**.

**Clinical therapists** are licensed by a state board, for example as an LMFT,
LPC or LCSW. Your sessions with them are healthcare, and HIPAA covers them.
Before a session can open, your therapist must have signed a Business
Associate Agreement with MyVow, which binds them to protect your records. You
do not sign that agreement.

Your therapist is a **mandated reporter**. By law they must report abuse or
neglect of a child, or of an elderly or dependent adult, and they must act on a
serious threat to harm yourself or someone else. In some states the duty also
covers domestic violence.

**Pastoral coaches** are ministers or biblical life coaches. Your
conversations with them are spiritual care. They are not healthcare, and HIPAA
does not cover them. Pastoral coaches hold no state clinical licence, give no
diagnoses, and carry no medical malpractice cover.

You may have heard that what you tell a minister is privileged. That privilege,
called **clergy-penitent privilege**, is set by **state law**, not by your
church. It differs from state to state, and whether it covers a conversation
depends on your state, your coach's role, and the circumstances. **It may not
apply to your conversations at all, and MyVow cannot promise you that it
does.** If keeping a specific matter confidential is critical to you, speak
with an attorney first.

**Pastors are mandated reporters too, in many states.** A pastoral coach may be
required by law to report abuse or neglect of a child, and in some states of an
elderly or dependent adult. In some states that duty applies even to what you
say in confidence. So please do not tell a pastoral coach about abuse believing
it will stay between the two of you. You can still talk about it. We want you
to know, before you do, that it may be reported.

You will be shown the full disclosure for whichever you choose, before you
connect. This one covers ChatRestore only.

## 3. In an emergency, do not use this app

ChatRestore is **not an emergency service** and not a crisis dispatcher. If you
are in immediate danger, being hurt, or thinking about harming yourself, leave
this app and get help now. The numbers are at the end of this page.

## 4. The safety lock, and what it cannot do

ChatRestore checks each message you send for signs of serious danger. It looks
for phrases that clearly signal danger. When a message is unclear, a separate
automated check judges it. The AI's own reply can also raise the alarm. When
any of these finds serious danger, the conversation **freezes** and an
emergency screen appears. Typing more will not dismiss it. To reopen the
conversation later, you confirm it is you with a verification code.

If that separate check cannot be reached, ChatRestore still answers you, and
the message is flagged for a member of our team to look at.

**No automated check catches everything.** The lock can miss real danger, and
it can trigger on a message you did not mean that way. It is a backstop, not a
substitute for calling for help. If you are in danger, do not wait for the app
to notice.

## 5. What we do with what you write

Your conversations are encrypted. They are not sold, not used for
advertising, and **not used to train** models. Messages that trip the safety
lock are recorded so a member of our team can review them.

By checking the box below, you confirm you have read and understood this, and
that you accept the limits described here.
${CRISIS_FOOTER}`.trim(),
}

/**
 * Every version of the AI-companion engagement disclosure, oldest first.
 *
 * The seed script derives its AI_COMPANION rows from this array and the test
 * suite pins a hash for every entry, so a v4 cannot be seeded without the suite
 * also demanding a pin for it, and v3 cannot be edited in place without its
 * pin failing. Same pattern as CLINICAL_NPP_VERSIONS and MYVOW_BAA_VERSIONS: a
 * version the seed names directly is a version no registry-driven test sees.
 *
 * activeDisclosureFor serves the highest seeded version, so the order here is
 * also the order members are moved through.
 */
export interface AiCompanionDisclosure {
  version: number
  title: string
  body: string
}

export const AI_COMPANION_DISCLOSURE_VERSIONS: readonly AiCompanionDisclosure[] = [
  { version: 1, ...AI_COMPANION_DISCLOSURE_V1 },
  { version: 2, ...AI_COMPANION_DISCLOSURE_V2 },
  { version: 3, ...CHATRESTORE_DISCLOSURE_V3 },
]
