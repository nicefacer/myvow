# Doctors marketplace — handing members to medical care

Proposed 2026-11-06 by the owner. Not approved, not built.

## The idea

When ChatRestore cannot resolve what a member is carrying, it hands them on to
a person. Today there are two kinds of person to hand to: a counsellor-coach
and a pastor, both on the existing marketplace. This adds a third: **certified
medical doctors, mostly psychiatrists**, for members who need medical attention
— including members who do not yet realise that they do.

The handoff ladder becomes:

1. ChatRestore helps, using Scripture, for as long as it can.
2. When it cannot, it offers — never sends — a person, under the consent rule
   that is already live (rule 6 of the system prompt, enforced in
   `src/lib/chatrestore/handoff.ts`): the member has to want it, and
   ChatRestore must know what kind of person fits, what they can afford, who
   they would prefer, and that it is not an emergency.
3. The person is one of: a **pastor**, a **counsellor-coach**, or a **medical
   doctor / psychiatrist**.

Emergencies are not part of this ladder. Danger to anyone still goes straight
to the emergency screen and crisis lines, without a consent question.

## What already exists for it

- `HANDOFF_KINDS` in `src/lib/covenant-response-schema.ts` already includes
  `medical_doctor`, so the model can already say that this is what a member
  needs.
- The server deliberately refuses to turn that answer into a marketplace offer
  (`no_doctors_yet` in `handoffReadiness`), because offering a pastor to
  someone who needs a psychiatrist is worse than no offer. Rule 6 tells the
  model to say so honestly and to encourage the member to see their own
  doctor. Building this marketplace is what lets that refusal go.
- Every agreement — including consent to a handoff — is already filed with a
  hidden reference (`conversation_agreements`).

## The hard line it must not cross

"Without knowing they do" must never become ChatRestore diagnosing anyone.
Rule 7 forbids diagnosis, symptom interpretation and medication advice, and
that stays. What ChatRestore can do is notice that what a member describes is
the kind of thing a doctor should look at — prolonged sleeplessness, not
eating, a low mood that has lasted months, substance use — and say, gently,
that a doctor is the right person for that part, and offer to help find one.
The doctor diagnoses. ChatRestore only opens the door.

## What has to be decided before anything is built

These are legal and clinical questions, not engineering ones:

1. **Corporate practice of medicine.** Many US states bar a company that is not
   owned by physicians from employing doctors or controlling medical
   decisions. A marketplace has to be structured so MyVow never directs care.
2. **Fee-splitting.** Many states forbid a doctor sharing a fee with a
   non-physician for a referral. The existing marketplace fee model may be
   unlawful applied to doctors as it stands. This needs counsel before any
   pricing is written down.
3. **Licensure across state lines.** A telehealth doctor generally must be
   licensed where the patient is. Matching must filter on the member's
   location, which means knowing it reliably.
4. **Verification.** Board certification and licence status checked against
   the state medical board and the NPI registry at onboarding and on a
   schedule, not once.
5. **HIPAA.** Doctors are covered entities. A BAA with each, and a minimum
   necessary handoff brief, shared only with the member's explicit consent.
6. **Prescribing.** Controlled substances over telehealth carry their own
   federal and state rules. Version one should exclude prescribing of
   controlled substances, or exclude prescribing altogether.
7. **Malpractice and liability.** Doctors carry their own malpractice cover;
   MyVow's position as the platform has to be stated in the marketplace terms.

## A cheaper first version worth weighing

Partner with an existing licensed telepsychiatry provider and make the handoff
a consented referral to them, rather than running a doctors marketplace
directly. It answers most of the questions above by putting them on a
provider whose business already answers them, and it lets ChatRestore's
handoff go live without waiting on a full marketplace build.

## First step

Take questions 1, 2 and 6 to healthcare counsel, and in parallel price one or
two telepsychiatry referral partnerships, before any design or code.
