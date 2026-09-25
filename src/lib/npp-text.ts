/**
 * The Notice of Privacy Practices for the clinical lane, and the registry of
 * its versions.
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
 * seeding a new row -- never editing a sealed string, because a recorded
 * acknowledgement points at the SHA-256 of what the member actually read. Two
 * things enforce that: the test suite pins each version's hash as a literal, so
 * an in-place edit fails the build, and the seed script compares the constant
 * against the sealed row, so an edit that also updated the pin is caught the
 * next time anyone seeds.
 *
 *
 * ---------------------------------------------------------------------------
 * 2026-09-19: v1's body WAS edited in place, once, to change the complaints
 * address from privacy@myvow.app to privacy@myvow.online -- the company does
 * not own myvow.app, so the notice named a mailbox that could not receive a
 * complaint, which is worse than a hash change. The edit was permitted ONLY
 * because both `engagement_consents` and `business_associate_agreements` were
 * empty: no member had acknowledged anything and no counselor had signed
 * anything, so no recorded acknowledgement pointed at the old hash. The stale
 * sealed rows were deleted inside a transaction that re-checked those two
 * counts and re-seeded. The moment a single acknowledgement exists this route
 * is closed, and the only correct move is a new version.
 * ---------------------------------------------------------------------------
 * Plain ASCII only. Non-ASCII characters are silently transliterated in this
 * repository, which would change the hash of a sealed body.
 */

export interface ClinicalNpp {
  /** Matches the `version` column of the seeded row and the "Version N." line the body prints. */
  version: number
  title: string
  effectiveFrom: Date
  body: string
}

export const CLINICAL_NPP_V1: ClinicalNpp = {
  version: 1,
  title: 'MyVow Notice of Privacy Practices (Clinical Services)',
  /**
   * Carried on the constant rather than defaulted at seed time, because the
   * body prints this same date. Seeding on any later day would otherwise put a
   * date in the text that disagrees with the `effectiveFrom` column gating
   * whether the document is servable -- drift inside an artifact whose whole
   * value is being tamper-evident. A test asserts the two agree.
   */
  effectiveFrom: new Date('2026-09-13T00:00:00Z'),
  body: `
# Notice of Privacy Practices

**THIS NOTICE DESCRIBES HOW MEDICAL INFORMATION ABOUT YOU MAY BE USED AND
DISCLOSED AND HOW YOU CAN GET ACCESS TO THIS INFORMATION. PLEASE REVIEW IT
CAREFULLY.**

**It covers your care with a licensed clinical therapist on MyVow, and nothing
else.**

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
protected health information** under this notice. What we do with it is set out
in the general MyVow **Privacy Policy**. That is the document to read for those
parts of MyVow, and it is where our promises about them live. This notice
neither repeats those promises nor changes them.

We would rather be plain about the difference than leave you to guess at it.
The rights in section 6 -- seeing your record, correcting it, asking for a list
of who we shared it with -- come from federal health privacy law, and that law
reaches your clinical care only. It does not reach what you type into
ChatRestore, what you say to a pastoral coach, or what you post in community.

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

**MyVow does not bill insurance.** We do not file claims with a health plan or
an employer benefit, so we send nothing about you to a payer. You pay for your
own sessions. If you want to claim the cost back from a plan yourself, ask us
for a receipt -- what you do with it after that is yours to decide.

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
  Two limits, so you are not surprised later. **Psychotherapy notes are not part
  of this right.** Those are your therapist's own notes about a session, kept
  separate from the rest of your record, and the law does not give you a right
  to a copy. You can still ask, and your therapist may say yes. The law also
  lets us withhold a record in a few narrow situations -- for example, when a
  professional judges that releasing it would put you or someone else in
  danger. If we ever withhold anything, we will tell you why in writing, and in
  most of those situations you can have that decision reviewed by another
  professional.
- **Ask us to correct it.** If something in your record is wrong or incomplete,
  ask us to amend it. If we decline, we will tell you why in writing, and you
  may file a statement of disagreement that stays with the record.
- **Get a list of disclosures.** You can ask for an accounting of when we shared
  your PHI, and with whom, apart from routine treatment, payment and operations.
- **Ask us to restrict what we share.** You can ask us to limit how your PHI is
  used or shared. We do not have to agree to every request. We **must** agree to
  one: if you pay for a session in full yourself, you can tell us not to share
  it with your health plan. On MyVow you always pay in full yourself and we
  never bill a plan, as section 3 says, so there is nothing we would be sending
  one -- but the right is yours under federal law, and you should know you hold
  it.
- **Ask us to contact you privately.** You can ask us to reach you at a
  particular address or phone number, or not to leave voicemail. You do not have
  to explain why. If your safety at home is the reason, please tell your
  therapist -- they will help.
- **Get a paper copy.** You can ask for this notice on paper at any time, even
  if you agreed to it on a screen.
- **Take back an authorisation.** See section 5.
- **Be told about a breach.** If your unsecured PHI is breached, we will notify
  you.

To use any of these, write to **privacy@myvow.online**, or ask your therapist.

## 7. Complaints

If you think your privacy rights have been violated, tell us. Write to
**privacy@myvow.online**. We will look into it and write back.

You can also complain directly to the federal government, at the **U.S.
Department of Health and Human Services, Office for Civil Rights**. You can file
online at **hhs.gov/ocr/complaints**, or by mail or phone. You do not have to
complain to us first.

**Nothing bad will happen to you for complaining.** We will not retaliate, we
will not drop your care, and we will not treat you differently for raising a
concern. That is your legal right, and it is also how we want to behave.

## 8. Our duties, and changes to this notice

We are **required by law** to protect the privacy of your protected health
information, to give you this notice of our legal duties and our privacy
practices for that information, to tell you if your unsecured PHI is breached,
and to follow the terms of the notice that is in force at the time.

We may change this notice. If we do, we will publish the new version and ask you
to acknowledge it before your next clinical session. The new terms will apply to
all PHI we hold at that point.

This version stays in force for care delivered while it was in force, and the
copy you acknowledged is kept exactly as you read it.

## 9. Effective date

**Effective September 13, 2026.** Version 1.

This notice applies to MyVow in its role as provider of clinical services, and
to the licensed clinical therapists providing that care. It does not apply to
the rest of what MyVow does. Questions go to **privacy@myvow.online**.

---

**MyVow is not an emergency service.** If you are in immediate danger, call 911.
The National Domestic Violence Hotline is **1-800-799-7233**, free and
confidential, 24 hours a day. The 988 Suicide & Crisis Lifeline is reachable by
calling or texting **988**.
`.trim(),
}

/**
 * Every version of the notice, oldest first.
 *
 * The seed script derives its NPP rows from this array and the test suite
 * iterates it, so a version added here is both seeded and subjected to every
 * scope, exclusion-list, heading, ASCII and seal assertion without anyone
 * remembering to wire it up in two more places.
 *
 * Naming a constant directly in those places is what would let a widened v2
 * ship green: while v1 is sealed its hash pin fires first, every scope
 * assertion below it is inert, and a v2 that quietly dropped `pastoral
 * coaching` from section 1 would be seeded and acknowledged without a single
 * test describing it.
 */
export const CLINICAL_NPP_VERSIONS: readonly ClinicalNpp[] = [CLINICAL_NPP_V1]
