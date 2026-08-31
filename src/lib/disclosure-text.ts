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
