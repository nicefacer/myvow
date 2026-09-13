/**
 * Version 1 of the Notice of Privacy Practices for the clinical lane.
 *
 * Scope is the point of this document. MyVow is only a covered entity for
 * sessions with a licensed clinical therapist booked through the marketplace.
 * ChatRestore, pastoral coaching, courses and community are outside it, and
 * the notice has to say so in the first section, in words a reader in distress
 * cannot miss. A notice that reads as platform-wide would pull every one of
 * those surfaces into HIPAA -- surfaces with no BAA chain and no
 * minimum-necessary controls.
 *
 * A good-faith draft, NOT counsel-approved copy. Legal review is a launch
 * blocker tracked outside this module. Revising means adding a v2 constant and
 * seeding a new row -- never editing this string, because a recorded
 * acknowledgement points at the SHA-256 of what the member actually read.
 *
 * Plain ASCII only. Non-ASCII characters are silently transliterated in this
 * repository, which would change the hash of a sealed body.
 */

export const CLINICAL_NPP_V1 = {
  title: 'MyVow Notice of Privacy Practices (Clinical Services)',
  body: `
# Notice of Privacy Practices

**This notice tells you how health information about you may be used and shared,
and how you can get access to it. Please read it carefully.**

## 1. What this notice covers

This notice covers **one thing**: your sessions with a **licensed clinical
therapist** booked through MyVow, and the records of those sessions. That
includes what you tell your therapist in session, your therapist's notes,
your intake and assessment forms, appointment records, and the billing records
for that care. In this notice we call that **protected health information**, or
**PHI**.

**This notice does not cover the rest of MyVow.** To be specific, it **does not
cover**:

- **ChatRestore**, the AI companion, including anything you type into it
- **pastoral coaching** and anything you say to a pastoral coach
- **courses** and anything you write in a course, workbook or assessment
- **community**, groups, and anything you post there
- the **marketplace** itself -- browsing providers, profiles and reviews
- anything you write anywhere on MyVow outside a clinical session

Those parts of MyVow are not health care, and what you write there is **not
protected health information** under this notice. They are governed by the
general MyVow **Privacy Policy**, not by this one. We still encrypt what you
write there, and we do not sell it, share it for advertising, or use it to
train artificial intelligence -- but that is our own policy, not the protection
federal health privacy law gives you in the clinical lane.

If you are ever unsure which one you are in: you are in the clinical lane when
you are working with a therapist who holds a state clinical licence, and only
then.

## 2. Treatment

Your therapist uses your PHI to care for you. That means reading your intake
before a first session, keeping notes, planning your treatment, and looking
back over what you have worked on together.

If you and your spouse are seen together, or if more than one clinician is
involved in your care, they may share what they need to share to treat you.
MyVow staff do not read your clinical records to provide treatment. Our systems
store them encrypted so that your treating therapist can reach them.

We will not use your clinical records to train artificial intelligence, and we
will not sell them. ChatRestore does not read them.

## 3. Payment

We use your PHI to get your care paid for. That means charging your payment
method, issuing receipts, and releasing funds held in escrow to your therapist
once a session is complete or a dispute is resolved.

What our billing systems see is kept to the minimum needed to take payment:
who was seen, when, for how long, at what rate. **What you talked about is not
part of a billing record.**

If you ask us to bill an insurer or an employer benefit on your behalf, we will
share what that payer requires. You can ask us not to, and pay for a session
yourself instead -- see Your Rights, below.

## 4. Health Care Operations

We use a limited amount of PHI to run the clinical service safely:

- **Quality review** -- checking that care meets professional standards.
- **Credential verification** -- confirming a therapist's licence is real,
  current, and in good standing with their state board.
- **Complaint handling** -- investigating a concern you raise about a therapist,
  which may require reading the records of the sessions you are complaining
  about.
- **Care coordination and safety** -- responding when someone may be at risk.

People doing this work see the least they need to do it. Vendors who handle PHI
for us -- our hosting, storage and payment processors -- are under a **business
associate agreement** that binds them to protect it.

## 5. Required by Law

There are limits to confidentiality, and you deserve to know them before you
start, not after.

Your therapist **may be legally required to break confidentiality**, without
your permission and sometimes without warning you first, when:

- they come to believe a **child** is being abused or neglected
- they come to believe an **elderly or dependent adult** is being abused or
  neglected
- they believe you intend **serious harm to yourself**
- they believe you intend **serious harm to another identifiable person**
- they are served a **valid court order or subpoena**

This is not something your therapist chooses, and it is not something MyVow can
waive for you. Your therapist will assert every protection the law allows them
to assert, but they cannot promise to defeat a valid court order.

We may also be required to release PHI to public health authorities, to health
oversight agencies, to a coroner or medical examiner, or where a specific law
otherwise compels it.

Outside those situations, we will not share your clinical records without your
written **authorisation**. Psychotherapy notes, marketing uses, and any sale of
your information always require your written authorisation first. You may take
that authorisation back at any time, in writing -- it will stop applying going
forward, though it cannot undo a disclosure already made while it was in force.

## 6. Your Rights

These are yours. Ask, and we will help you use them.

- **See and get a copy of your record.** You can ask for your clinical record
  and get it, usually within 30 days. There may be a reasonable fee for copying.
- **Ask us to correct it.** If something in your record is wrong or incomplete,
  ask us to amend it. If we decline, we will tell you why in writing, and you
  may file a statement of disagreement that stays with the record.
- **Get a list of disclosures.** You can ask for an accounting of when we shared
  your PHI, and with whom, apart from routine treatment, payment and operations.
- **Ask us to restrict what we share.** You can ask us to limit how your PHI is
  used or shared. We do not have to agree to every request. We **must** agree to
  one: if you pay for a session in full yourself, you can tell us not to share
  it with your health plan.
- **Ask us to contact you privately.** You can ask us to reach you at a
  particular address or phone number, or not to leave voicemail. You do not have
  to explain why. If your safety at home is the reason, please tell your
  therapist -- they will help.
- **Get a paper copy.** You can ask for this notice on paper at any time, even
  if you agreed to it on a screen.
- **Take back an authorisation.** See section 5.
- **Be told about a breach.** If your unsecured PHI is breached, we will notify
  you.

To use any of these, write to **privacy@myvow.app**, or ask your therapist.

## 7. Complaints

If you think your privacy rights have been violated, tell us. Write to
**privacy@myvow.app**. We will look into it and write back.

You can also complain directly to the federal government, at the **U.S.
Department of Health and Human Services, Office for Civil Rights**. You can file
online at **hhs.gov/ocr/complaints**, or by mail or phone. You do not have to
complain to us first.

**Nothing bad will happen to you for complaining.** We will not retaliate, we
will not drop your care, and we will not treat you differently for raising a
concern. That is your legal right, and it is also how we want to behave.

## 8. Changes to this notice

We may change this notice. If we do, we will publish the new version and ask you
to acknowledge it before your next clinical session. The new terms will apply to
all PHI we hold at that point.

This version stays in force for care delivered while it was in force, and the
copy you acknowledged is kept exactly as you read it.

## 9. Effective date

**Effective September 13, 2026.** Version 1.

This notice applies to MyVow and to the licensed clinical therapists providing
care through it. Questions go to **privacy@myvow.app**.

---

**MyVow is not an emergency service.** If you are in immediate danger, call 911.
The National Domestic Violence Hotline is **1-800-799-7233**, free and
confidential, 24 hours a day. The 988 Suicide & Crisis Lifeline is reachable by
calling or texting **988**.
`.trim(),
}
