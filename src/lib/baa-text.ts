/**
 * The HIPAA Business Associate Agreement, and the registry of its versions.
 *
 * Direction is the thing to get right here. MyVow is the covered entity for
 * clinical services booked through the marketplace -- that is what the Notice
 * of Privacy Practices tells members -- so the counterparty signing this
 * agreement is the *business associate*: a licensed clinical therapist
 * handling records on MyVow's behalf, or a church whose staff do. The ledger
 * behind it assumes the same direction (one counterparty per row, a signer who
 * is not MyVow), and the matching gate reads it that way. Flipping the roles in
 * a later version would leave every stored signature describing an obligation
 * that runs the other way.
 *
 * Tracks 45 CFR 164.504(e), which lists what a business associate contract must
 * contain. A good-faith draft, NOT counsel-approved copy. Legal review is a
 * launch blocker tracked outside this module.
 *
 * Revising means adding a v2 constant and seeding a new row -- never editing a
 * sealed string, because a recorded signature points at the SHA-256 of what the
 * counterparty actually agreed to, and signBaa recomputes that hash and refuses
 * if it has moved. Two things enforce it: the test suite pins each version's
 * hash as a literal, so an in-place edit fails the build, and the seed script
 * compares the constant against the sealed row, so an edit that also updated
 * the pin is caught the next time anyone seeds.
 *
 * v1 was edited in place once, on 2026-09-16, while the ledger held zero
 * signatures (the dev database had been reset and nothing was in production):
 * Recitals added, the safeguards split into what the signer must do and what
 * MyVow's platform does, and the reporting window kept at five business days.
 * With no signature pointing at the old hash there was no evidentiary chain to
 * break. From the first signature on, the rule above is absolute.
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
 * 2026-10-17: v1's body was edited in place a third time, in the paragraph on
 * what MyVow's platform does, to say it requires an emailed verification code
 * as its second factor, naming the factor that code replaced before launch.
 * Same condition as above and the same limit: pre-launch, with no signature
 * on record to point at the old hash. The pin in baa-text.test.ts moved with
 * it. A sealed row seeded earlier needs
 * `disclosures:seed` to be re-sealed; that is the owner's step, not this file's.
 * ---------------------------------------------------------------------------
 * Plain ASCII only. Non-ASCII characters are silently transliterated in this
 * repository, which would change the hash of a sealed body.
 */

export interface MyVowBaa {
  /** Matches the `version` column of the seeded row and the "Version N." line the body prints. */
  version: number
  title: string
  effectiveFrom: Date
  body: string
}

export const MYVOW_BAA_V1: MyVowBaa = {
  version: 1,
  title: 'MyVow Business Associate Agreement',
  /**
   * Carried on the constant rather than defaulted at seed time, because the
   * body prints this same date. Seeding on any later day would otherwise put a
   * date in the text that disagrees with the `effectiveFrom` column gating
   * whether the agreement is servable at all. A test asserts the two agree.
   */
  effectiveFrom: new Date('2026-09-13T00:00:00Z'),
  body: `
# Business Associate Agreement

This Business Associate Agreement ("Agreement") is entered into between
**MyVow** ("Covered Entity") and the individual or organisation accepting it
("Business Associate"). It is required by the Health Insurance Portability and
Accountability Act of 1996, the Health Information Technology for Economic and
Clinical Health Act, and their implementing regulations at 45 CFR Parts 160 and
164 (together, the "HIPAA Rules").

**Which way this runs.** MyVow is the covered entity for clinical services
booked through its marketplace. If you are a licensed clinical therapist
delivering that care, or a church whose staff handle the records of that care,
you create, receive, maintain or transmit protected health information on
MyVow's behalf, and you are a business associate. This Agreement states what
you must do with that information. It takes effect before you receive any of
it, and it binds you for as long as you hold any of it.

## Recitals

WHEREAS, Business Associate wishes to utilize the digital marketplace, artificial intelligence triage infrastructure, and practice management tools provided by Covered Entity; and WHEREAS, in connection with these services, Business Associate may create, receive, maintain, or transmit Protected Health Information ("PHI") on behalf of Covered Entity, subject to the Health Insurance Portability and Accountability Act of 1996 ("HIPAA"), the Health Information Technology for Economic and Clinical Health Act ("HITECH"), and corresponding regulations.

## 1. Definitions

Terms used but not defined here have the meaning given to them in the HIPAA
Rules. The following are stated in full because the rest of this Agreement
turns on them.

- **Protected Health Information ("PHI")** has the meaning given at 45 CFR
  160.103, limited to information Business Associate creates, receives,
  maintains or transmits for or on behalf of Covered Entity. On MyVow that
  means clinical session records, therapist notes, intake and assessment forms,
  appointment records, and the billing records for clinical care.
- **Electronic Protected Health Information ("ePHI")** means PHI held or
  transmitted in electronic form. On MyVow, effectively all of it.
- **Covered Entity** means MyVow in its role as provider of clinical services,
  as described in the MyVow Notice of Privacy Practices (Clinical Services).
- **Business Associate** means the counterparty accepting this Agreement, as
  defined at 45 CFR 160.103.
- **Breach** has the meaning given at 45 CFR 164.402: the acquisition, access,
  use or disclosure of PHI in a manner not permitted by the Privacy Rule which
  compromises the security or privacy of the PHI, subject to the exclusions and
  the risk assessment that section sets out.
- **Security Incident** has the meaning given at 45 CFR 164.304: the attempted
  or successful unauthorised access, use, disclosure, modification or
  destruction of information, or interference with system operations in an
  information system.
- **Individual** means the person who is the subject of the PHI, and includes a
  personal representative under 45 CFR 164.502(g).
- **Subcontractor** means a person to whom Business Associate delegates a
  function, activity or service involving PHI, other than a member of its own
  workforce.
- **Required by Law** has the meaning given at 45 CFR 164.103.
- **Secretary** means the Secretary of the U.S. Department of Health and Human
  Services or their designee.

## 2. Permitted uses and disclosures, and minimum necessary

Business Associate may use or disclose PHI **only** as follows.

- To perform the services it was engaged to perform for Covered Entity --
  delivering clinical care to the individual, documenting that care,
  coordinating it, and being paid for it.
- As Required by Law.
- For its own proper management and administration, or to carry out its legal
  responsibilities. If such a use requires disclosing PHI to a third party,
  Business Associate may do so only where the disclosure is Required by Law, or
  where it first obtains written assurances from the recipient that the
  information will be held confidentially, used only as it was disclosed for,
  and that the recipient will notify Business Associate of any breach of
  confidentiality it becomes aware of.
- To provide data aggregation services relating to the health care operations
  of Covered Entity, where Covered Entity has asked for them.

Business Associate **may not** use or disclose PHI in any manner that would
violate Subpart E of 45 CFR Part 164 if done by Covered Entity, except as
permitted for its own management and administration above.

Business Associate **may not** sell PHI, use or disclose it for marketing, or
use or disclose psychotherapy notes, without a valid written authorisation from
the Individual.

Business Associate **may not** use or disclose PHI to train artificial
intelligence models, whether its own or a third party's.

**Minimum necessary.** Every use, disclosure and request is limited to the
minimum amount of PHI reasonably necessary to achieve its purpose, as required
by 45 CFR 164.502(b) and 164.514(d). Treatment of the individual is the
exception the rule itself names: a clinician treating a person may see what
they need to treat that person.

## 3. Safeguards

Business Associate shall use appropriate **administrative, physical and
technical** safeguards, and shall comply with Subpart C of 45 CFR Part 164
(the Security Rule) with respect to ePHI, to prevent any use or disclosure of
PHI not permitted by this Agreement. These obligations are the ones an
individual clinician or a church office can meet with its own devices and
accounts. At a minimum this means:

- **Encryption in transit.** PHI is transmitted only over encrypted channels.
  No PHI by unencrypted email, SMS, or consumer chat applications.
- **Encryption at rest.** PHI stored on any device or service -- laptop, phone,
  backup drive, cloud storage -- is encrypted at rest, for example with the
  full-disk encryption the device's operating system provides.
- **Access control.** Unique accounts per person, no shared logins, multi-factor
  authentication wherever the system offers it, and access removed on the day
  someone leaves.
- **Workforce.** Business Associate trains everyone in its workforce who touches
  PHI on these obligations, and ensures they are bound by them.
- **Devices and disposal.** Screens are locked when unattended, devices holding
  PHI are not left unsecured, and media is destroyed so PHI cannot be
  reconstructed.
- **No shadow copies.** PHI is not copied out of MyVow's systems into personal
  files, spreadsheets, notebooks or AI tools except where necessary to deliver
  care and protected to the same standard.

**What MyVow's platform does.** PHI held inside MyVow's platform is protected
by controls MyVow operates, not Business Associate. The platform encrypts that
PHI at rest with AES-256-GCM under envelope encryption, in which the keys that
encrypt the data are themselves encrypted by a separate key-encryption key. It
serves the platform only over encrypted HTTPS connections, and it requires a
verification code, emailed to the user and valid for five minutes, as a second factor at sign-in. Business Associate is not required to
operate these controls. They do not relieve Business Associate of the
obligations above for PHI it holds outside the platform.

## 4. Reporting

Business Associate shall report to Covered Entity, at **privacy@myvow.online**:

- any **use or disclosure of PHI not permitted** by this Agreement;
- any **Security Incident** of which it becomes aware; and
- any **Breach** of unsecured PHI, as required by 45 CFR 164.410.

**Within five (5) business days of discovery.** Discovery means the first day on
which the incident is known, or by exercising reasonable diligence would have
been known, to Business Associate or any member of its workforce other than the
person who caused it. This period is deliberately shorter than the outer limit
the regulation allows, because Covered Entity carries its own notification
deadlines running from the same date of discovery.

A report shall identify, so far as it is then known: each Individual whose PHI
was or is reasonably believed to have been involved, what happened, when it
happened, when it was discovered, the nature of the information involved, who
made the impermissible use or disclosure and who received it, what has been
done to mitigate and to investigate, and what remains unknown. Business
Associate shall supplement the report as it learns more, and shall cooperate
with any investigation or notification Covered Entity undertakes.

Business Associate shall **mitigate**, to the extent practicable, any harmful
effect known to it of a use or disclosure of PHI in violation of this
Agreement. Business Associate shall take immediate, assertive mitigative actions to resolve the breach and protect the integrity of the remaining systems.

Routine unsuccessful attempts that have no effect on PHI -- blocked scans,
failed logins, refused connections -- may be reported in the aggregate on
request rather than individually. Nothing in this paragraph applies to an
incident that reached PHI.

## 5. Subcontractors

Business Associate shall ensure that **any subcontractor** that creates,
receives, maintains or transmits PHI on its behalf agrees **in writing** to
restrictions and conditions at least as protective as those that apply to
Business Associate under this Agreement, as required by 45 CFR
164.502(e)(1)(ii) and 164.308(b)(2). These terms flow down in full, including
the reporting deadline in section 4.

Business Associate remains responsible to Covered Entity for its
subcontractors' handling of PHI. Engaging a subcontractor does not divide the
obligation; it adds a party to it.

## 6. Access, amendment and accounting

Business Associate shall cooperate with the rights the Privacy Rule gives
Individuals, and shall do so in time for Covered Entity to meet its own
deadlines.

- **Access (45 CFR 164.524).** Business Associate shall make PHI in a
  designated record set available to Covered Entity, or at Covered Entity's
  direction to the Individual, within **ten (10) business days** of a request.
- **Amendment (45 CFR 164.526).** Business Associate shall make PHI in a
  designated record set available for amendment, and shall incorporate any
  amendment Covered Entity directs, within **ten (10) business days**.
- **Accounting (45 CFR 164.528).** Business Associate shall document
  disclosures of PHI, and information related to them, that would be required
  for Covered Entity to respond to a request for an accounting, and shall
  provide that documentation within **ten (10) business days** of a request.

If an Individual asks Business Associate directly for any of these, Business
Associate shall forward the request to Covered Entity at **privacy@myvow.online**
within five (5) business days rather than answering it alone, so that one
complete answer is given and recorded.

## 7. Availability of records to the Secretary

Business Associate shall make its internal practices, books and records
relating to the use and disclosure of PHI received from, or created or received
on behalf of, Covered Entity available to the **Secretary** for purposes of
determining compliance with the HIPAA Rules, as required by 45 CFR
164.504(e)(2)(ii)(I). Business Associate shall notify Covered Entity of any
such request as soon as it is permitted to do so.

## 8. Term and termination

**Term.** This Agreement takes effect on the date it is signed and continues
until all PHI is returned or destroyed under this section, or until protections
are extended under it.

**Termination for cause.** Covered Entity may terminate this Agreement, and the
underlying engagement, if Business Associate materially breaches it. Covered
Entity may allow a reasonable period to cure, and may end the arrangement
immediately where cure is not possible. Termination of this Agreement ends
Business Associate's authority to use or disclose PHI for any purpose other
than returning or destroying it.

**On termination.** Business Associate shall return to Covered Entity, or
destroy or anonymize, all PHI it holds in any form, including PHI held by its
subcontractors, and shall retain no copies -- except as this section otherwise
provides.

**Where return or destruction is infeasible.** Where returning or destroying
PHI is infeasible -- most commonly because a clinician is subject to a state
record-retention period for the clinical records of their own patients, or
because a legal hold applies -- Business Associate shall notify Covered Entity
in writing of the conditions that make it infeasible, shall extend the
protections of this Agreement to that PHI, and shall limit further uses and
disclosures to the purposes that make return or destruction infeasible, for as
long as it retains the information.

**Survival.** The obligations in sections 2, 3, 4, 5, 7 and this section
survive termination of this Agreement for as long as Business Associate retains
any PHI. Section 7 and the documentation requirements survive for six years in
any event, matching the retention period at 45 CFR 164.530(j).

## 9. Signature by click-through

This Agreement is entered into by **click-through**. By accepting it, Business
Associate agrees to be bound by it, and represents that the person accepting it
is authorised to bind the organisation named.

MyVow records, at the moment of acceptance: the **timestamp**, the **SHA-256
hash** of this exact text, and the **name**, **title** and **email address**
entered by the person accepting. Those five things together constitute the
signature, and the parties agree they satisfy any requirement that this
Agreement be in writing and signed. This is an electronic signature under the
Electronic Signatures in Global and National Commerce Act and the Uniform
Electronic Transactions Act, and neither party will contest its validity on the
ground that it is electronic.

The recorded hash is what makes the signature meaningful: it identifies the
exact text that was accepted, so what was agreed to can be reproduced and
proved later. MyVow does not edit an agreement that has been signed. A revision
is published as a new version with its own hash, and is signed again.

The signature record is kept as an append-only entry that cannot be altered
after the fact, and is retained for at least six years from the date this
Agreement was last in effect, as 45 CFR 164.530(j) requires.

**Effective September 13, 2026.** Version 1.

Questions about this Agreement go to **privacy@myvow.online**.
`.trim(),
}

/**
 * Every version of the agreement, oldest first.
 *
 * The seed script derives its BAA rows from this array and the test suite
 * iterates it, so a version added here is both seeded and subjected to every
 * heading, clause, ASCII and seal assertion without anyone remembering to wire
 * it up in two more places.
 *
 * Naming a constant directly in those places is what would let a weakened v2
 * ship green: while v1 is sealed its hash pin fires first, every clause
 * assertion below it is inert, and a v2 that quietly dropped the reporting
 * deadline or the subcontractor flow-down would be seeded and signed without a
 * single test describing it.
 */
export const MYVOW_BAA_VERSIONS: readonly MyVowBaa[] = [MYVOW_BAA_V1]
