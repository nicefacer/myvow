# MyVow Phase 3 --- The Global Counsellor Operating System

## Expanded product strategy, operating model, requirements and delivery blueprint

**Working draft:** 1 November 2026\
**Status:** Product strategy and implementation proposal\
**Product thesis:** MyVow should become the operating system that helps
qualified counsellors build, run, grow and diversify a sustainable
practice---while helping clients find safe, appropriate support.

> **Important status distinction:** This document expands the supplied
> Phase 3 plan. Statements about what is already built are carried
> forward from that source and have not been independently audited
> against the live repository. All new capabilities, prices, models,
> policies and sequencing are proposals until validated by product,
> engineering, clinical/safeguarding, legal and commercial owners.

------------------------------------------------------------------------

# 1. Executive summary

MyVow already has a substantial foundation described in the Phase 3
source: a marketplace, provider storefronts and offers, booking, live
sessions, courses, groups, payments/escrow, church plans, member
check-ins, AI capabilities and training infrastructure. The strategic
gap is that providers can sell through MyVow but cannot yet manage the
full lifecycle of a professional practice from one place.

Phase 3 should close that gap by turning MyVow into a **global
counsellor practice and growth platform**, not merely adding a
collection of dashboard features.

The product must help a counsellor:

1.  **Get discovered** by the right clients.
2.  **Convert interest into paid work** with clear offers, booking,
    intake and follow-up.
3.  **Deliver excellent support** with secure workspaces, session
    workflows, care plans and communication.
4.  **Demonstrate progress responsibly** without promising outcomes or
    misusing clinical measures.
5.  **Operate professionally** with scheduling, payments, records,
    policies, reporting and administration.
6.  **Grow revenue** through packages, retainers, groups, workshops,
    courses, referrals and digital products.
7.  **Protect their practice** through scope-of-practice controls,
    safeguarding, privacy, supervision and reliable operations.
8.  **Work across borders** with country-aware provider verification,
    currency, tax, payments, language, privacy and regulatory workflows.

The core commercial proposition is:

> **MyVow helps counsellors earn more, spend less time on
> administration, deliver a more consistent client experience and build
> a trusted practice---without compromising client safety or
> professional standards.**

The proposed product has five connected layers:

-   **Practice OS:** run the day-to-day practice.
-   **Growth Engine:** attract, convert, retain and diversify revenue.
-   **Trust, Quality & Professional Development:** verify providers,
    support supervision and maintain standards.
-   **Church & Organisation Suite:** enable institutions to coordinate
    care and fund access.
-   **Healing & Empowerment:** offer structured programs and carefully
    governed peer support.

The original four-suite flywheel remains useful. This expansion makes
trust, safety and global operations cross-cutting foundations rather
than isolated features.

## 1.1 The business outcome

MyVow should measure success in terms of provider economic outcomes and
client safety---not just feature usage.

**Primary provider outcome:** increase the amount of sustainable,
appropriate revenue a provider earns through MyVow while reducing the
time and cost required to operate their practice.

**Primary client outcome:** make it easier to find an appropriately
qualified provider, understand the service and price, receive consistent
support, and access a safe route when the service is not suitable.

**Primary platform outcome:** grow trusted supply, completed paid
engagements, repeat use and recurring software revenue while keeping
serious safety incidents, privacy failures and misleading claims low.

## 1.2 What Phase 3 is---and is not

Phase 3 is:

-   A practice-management and business-growth layer.
-   A trusted marketplace and professional-services infrastructure.
-   A workflow layer connecting discovery, booking, care delivery,
    payment and follow-up.
-   A platform that can support multiple provider types, subject to
    clearly separated permissions and scopes.

Phase 3 is not:

-   A claim that every MyVow provider is a licensed mental-health
    clinician.
-   A replacement for a provider's professional judgement, supervision
    or local legal obligations.
-   An AI therapist, diagnostic engine or emergency service.
-   A universal electronic health record compliant with every country's
    laws by default.
-   A promise that a MyVow certificate is equivalent to a government
    licence or professional registration.

------------------------------------------------------------------------

# 2. Product vision, positioning and principles

## 2.1 Positioning

**For counsellors and helping professionals:** MyVow is the business and
practice platform that helps you attract clients, manage your work,
deliver services, grow revenue and build trust.

**For clients:** MyVow is a trusted place to discover appropriate
support, understand your options and work with a provider whose
qualifications and service boundaries are clear.

**For churches and organisations:** MyVow helps coordinate care, equip
teams and connect people to qualified support while respecting
confidentiality.

## 2.2 Provider segments

Do not treat "counsellor" as one uniform role. The product needs a
provider taxonomy that reflects training, legal authority and service
scope.

  -------------------------------------------------------------------------------
  Provider category       Typical services        Platform permissions and limits
  ----------------------- ----------------------- -------------------------------
  Licensed/regulated      Psychotherapy,          Clinical workflows only after
  clinical professional   mental-health           country/jurisdiction-specific
                          assessment and          verification; diagnosis and
                          treatment within local  clinical documentation only
                          scope                   where legally permitted

  Registered              Counselling within the  Scope and title depend on
  counsellor/therapist    relevant professional   jurisdiction; verification must
                          framework               show the actual credential and
                                                  issuing body

  Professional coach      Goal-oriented coaching, Non-clinical scope; no
                          relationship or life    diagnosis or representation as
                          coaching                a clinician

  Pastoral counsellor /   Faith-integrated        Clear pastoral disclosure,
  clergy                  pastoral care           confidentiality limits and
                                                  referral pathways; not
                                                  automatically a clinical
                                                  service

  Peer supporter          Lived-experience        Restricted scope, training,
                          support within a        supervision and escalation
                          defined program         requirements; no clinical
                                                  claims

  Group facilitator /     Courses, workshops,     Program-specific permissions
  educator                support groups and      and safeguarding requirements
                          education               

  Supervisor / trainer    Professional            Credential and eligibility
                          supervision,            verification appropriate to the
                          consultation and        supervision being offered
                          training                
  -------------------------------------------------------------------------------

A person may hold more than one role, but permissions should be granted
per role, service and jurisdiction---not simply because the person has
one approved account.

## 2.3 Product principles

1.  **Trust before growth:** growth features must not weaken
    verification, privacy or safety.
2.  **One provider profile, many revenue streams:** providers should be
    able to sell sessions, packages, retainers, groups, workshops,
    courses and digital resources.
3.  **One connected client journey:** discovery, booking, consent,
    delivery, payment and follow-up should work together.
4.  **Global by design, locally compliant:** country-specific rules must
    be explicit and configurable.
5.  **Provider control:** providers own their offers, schedule,
    policies, brand and business decisions within platform rules.
6.  **Client agency:** clients control consent, communication
    preferences, sharing and access to their information.
7.  **AI assists; humans decide:** AI output remains reviewable and
    cannot independently diagnose, make clinical decisions or determine
    a person's eligibility for care.
8.  **Safety is never paywalled:** crisis routing, safeguarding
    escalation and essential privacy controls are available on every
    plan.
9.  **Accessible by default:** mobile-first, low-bandwidth, accessible
    and usable across languages and assistive technologies.
10. **Interoperability and portability:** avoid locking providers or
    clients into proprietary data formats; support export and documented
    integrations.
11. **Explainable economics:** every fee, payout, refund, tax deduction
    and subscription charge must be understandable.
12. **Measure outcomes carefully:** do not turn small, biased or
    unvalidated samples into public performance claims.

------------------------------------------------------------------------

# 3. Where MyVow stands: baseline and gaps

The supplied Phase 3 document describes the following baseline. These
are source-derived statements, not a fresh code audit.

  ----------------------------------------------------------------------------------
  Area                    Existing foundation described in Important gap to close
                          the source                       
  ----------------------- -------------------------------- -------------------------
  Marketplace and selling Storefronts, gigs/products,      Lead capture, conversion
                          packages, retainers, sliding     analytics, reputation
                          scale, discounts, add-ons,       controls, provider CRM
                          escrow, Stripe Connect payouts,  and global discovery
                          boosts and ranking               filters

  Delivery                Scheduling, self-booking,        Intake, structured case
                          LiveKit rooms, course builder,   workflows, secure notes,
                          AI course writer, forums, groups care plans, client
                          and prayer circles               portal, attendance and
                                                           continuity

  Measurement             Weekly check-ins, mood log,      Validated/appropriately
                          marriage milestones and course   licensed instruments,
                          progress                         measurement governance,
                                                           outcomes reporting and
                                                           data quality

  AI                      Course/blog/moderation/support   Consent-aware note
                          agents and ChatRestore safety    drafting, session
                          pipeline                         preparation,
                                                           administrative copilot
                                                           and strict clinical AI
                                                           boundaries

  Learning and            Provider training, CE credential Credential verification,
  credentials             logic and certificates           expiry tracking,
                                                           supervision, complaints,
                                                           remediation and public
                                                           credential explanations

  Churches                Church plans, sermon ingestion,  Care-team workflow,
                          doctrinal profile and aggregate  permissions, referral
                          dashboard                        tracking, program
                                                           licensing and
                                                           institutional
                                                           safeguarding

  Money                   Existing marketplace payment     Multi-currency ledger,
                          rails and payouts                tax documentation, payout
                                                           reconciliation,
                                                           chargebacks, provider
                                                           financial reporting and
                                                           country coverage

  Operations              Existing Next.js/Prisma stack    Support tooling, audit
                          and established product slices   operations, incident
                                                           response, data export,
                                                           service reliability and
                                                           internal admin workflows
  ----------------------------------------------------------------------------------

The source also identifies two important monetisation facts:

-   Coaches currently monetise MyVow through marketplace fees, boosts
    and training rather than a functioning coach SaaS subscription.
-   Coach accounts are floored at MIRACLE for member features, so
    coach-specific entitlements need a distinct plan model.

The stale coach-marketplace copy about the booking calendar should be
corrected if the Slice 20 calendar is live, as the source notes.

## 3.1 The missing end-to-end workflow

The largest gap is not any single feature. It is the lack of a connected
practice lifecycle:

**Discover → Enquire → Qualify → Book → Pay → Consent → Intake → Deliver
→ Document → Follow up → Measure → Retain / Refer → Reconcile.**

Every stage needs:

-   A clear owner.
-   A state transition.
-   Client and provider notifications.
-   Permission checks.
-   An audit event where appropriate.
-   Recovery handling when something fails.
-   Analytics that do not expose private client information.

------------------------------------------------------------------------

# 4. The complete product architecture

The original four suites should be retained, with two additional
cross-cutting layers.

## 4.1 Suite A --- Practice OS

The daily workspace for solo providers and teams.

-   Provider dashboard and daily agenda.
-   Client relationship management.
-   Intake, consent and disclosures.
-   Scheduling, availability and time zones.
-   Secure session notes and document storage.
-   Care plans, goals and homework.
-   Client portal and secure messaging.
-   Reminders, cancellations and no-show workflows.
-   Billing, receipts and provider finance.
-   Practice analytics and operational reports.
-   Team management and supervision workflows.

## 4.2 Suite B --- Growth Engine

The system that helps providers earn more.

-   Profile and marketplace conversion optimisation.
-   Lead capture and CRM.
-   Quiz and educational funnels.
-   Email marketing and consent-managed messaging.
-   Packages, retainers, memberships and subscriptions.
-   Workshops, cohorts and group programs.
-   Courses and digital resources.
-   Referral partnerships.
-   Content studio and publishing calendar.
-   Reputation and review management.
-   Pricing experiments and business coaching.
-   Revenue analytics and forecasting.

## 4.3 Suite C --- Trust, Quality & Professional Development

A new foundational suite. Trust should not be an optional add-on.

-   Identity and credential verification.
-   Jurisdiction and scope-of-practice registry.
-   Licence/registration expiry monitoring.
-   Insurance and business verification where applicable.
-   Background checks where lawful and appropriate.
-   Provider code of conduct and policy attestations.
-   Client complaints and dispute workflows.
-   Supervision and peer consultation.
-   Continuing professional development records.
-   Credential ladder and competency assessment.
-   Quality assurance and safeguarding case management.
-   Publicly understandable credential labels.

## 4.4 Suite D --- Church & Organisation Suite

The institutional product for churches, nonprofits, employers, schools
and other approved organisations.

-   Organisation workspace and multiple locations.
-   Care requests and triage.
-   Referral directory and funded referrals.
-   Care-team roles and permissions.
-   Program licences and group enrolment.
-   Lay-helper training and supervision.
-   Employee/member assistance pathways where appropriate.
-   Aggregate reporting with privacy thresholds.
-   Organisation billing, seat management and grants.
-   Safeguarding and incident escalation.

## 4.5 Suite E --- Healing & Empowerment

Structured education and peer support that may help members build skills
and, where appropriate, progress into supervised non-clinical helping
roles.

-   Guided programs.
-   Psychoeducation and self-help resources.
-   Facilitated peer rooms.
-   Group courses.
-   Optional referral to a qualified professional.
-   Peer supporter training.
-   Competency checks and practicum.
-   Supervision and ongoing monitoring.
-   Restricted peer-support marketplace listings.

The original source calls these four suites and groups the practice,
growth, church and healing journeys. This expanded architecture makes
Trust, Quality & Professional Development an explicit layer because
every other suite depends on it.

------------------------------------------------------------------------

# 5. Suite A --- Practice OS: detailed requirements

## 5.1 Provider home and daily command centre

The provider home should answer: "What do I need to do today, what needs
attention, and how is my practice performing?"

**Dashboard modules:**

-   Today's sessions, location/link and time-zone display.
-   New enquiries and unresponded leads.
-   Intake forms awaiting completion.
-   Consent or disclosure documents awaiting signature.
-   Notes awaiting review/signature.
-   Homework and care-plan items due for review.
-   Payment failures, refunds and payout status.
-   Upcoming renewals and expiring credentials.
-   Client follow-ups due.
-   Supervision tasks and team approvals.
-   Alerts requiring action, separated from ordinary notifications.

**Requirements:**

-   Customisable widgets and role-specific views.
-   Calendar and list views.
-   Clear separation between clinical/sensitive alerts and business
    notifications.
-   No sensitive client details in push notifications or email subject
    lines.
-   Empty states that teach the provider what to do next.
-   Mobile-responsive experience with fast access to the next
    appointment.

## 5.2 Client CRM and workspace

Build on the source's proposed ClientWorkspace model.

Each workspace represents a provider-client engagement, not necessarily
a single person. Support individuals, couples, families and group
participants with explicit relationship models.

**Core functions:**

-   Enquiry, prospect and client records.
-   Pipeline: New enquiry → Contacted → Discovery → Intake → Active →
    Paused → Completed → Alumni / Referred.
-   Multiple participants and authorised contacts.
-   Relationship links for couples/families.
-   Engagement type and service purchased.
-   Assigned provider and team members.
-   Consent and disclosure status.
-   Appointment history and attendance.
-   Secure communication history.
-   Care plan and homework status.
-   Invoice/payment status.
-   Referral and discharge summary.
-   Client-requested data access/export/deletion workflow where legally
    applicable.

**Important additions:**

-   Duplicate detection and safe merge.
-   Import from CSV with field mapping and preview.
-   Data export in a usable format.
-   Client archive and retention controls.
-   Record correction/addendum process.
-   Client transfer/handoff with explicit authorisation.
-   Separate administrative notes from clinical/pastoral records.
-   Household billing without exposing one family member's private
    records to another.
-   Couples confidentiality policy: clearly define whether records are
    joint, individual or mixed before collecting sensitive information.

## 5.3 Enquiry, discovery and qualification

Before a workspace becomes an active engagement, providers need a safe
way to determine whether the request fits their service.

-   Enquiry forms with minimal data collection.
-   Service-specific eligibility questions.
-   Preferred language, time zone and contact method.
-   Country/jurisdiction and current location when necessary for service
    eligibility or emergency planning.
-   Clear disclosure that an enquiry form is not an emergency channel.
-   Availability for a brief introductory call, if offered.
-   Provider response-time expectations.
-   Decline, waitlist and referral templates.
-   A structured "not suitable for my scope" pathway.
-   No automated rejection based on sensitive traits or unsupported risk
    inference.

The platform should avoid collecting detailed clinical histories before
a provider relationship and appropriate consent exist.

## 5.4 Intake, consent and disclosures

The source proposes a form builder and immutable versions. Expand this
into a complete consent lifecycle.

**Form capabilities:**

-   Drag-and-drop builder.
-   Templates by service and provider category.
-   Conditional questions and required-field logic.
-   Versioning and immutable sent copies.
-   Save-and-resume.
-   E-signature where legally valid.
-   Language variants.
-   Accessibility support.
-   Client and provider copies.
-   Expiry, renewal and re-consent triggers.

**Consent and disclosure library:**

-   Service agreement and scope.
-   Fees, billing and refund/cancellation policy.
-   Confidentiality and its limits.
-   Telehealth and cross-border limitations.
-   Emergency and crisis limitations.
-   AI-assisted documentation disclosure.
-   Recording consent as a separate, optional consent.
-   Data sharing and referral consent.
-   Couples/family confidentiality policy.
-   Group confidentiality expectations and limits.
-   Parent/guardian consent and minor assent where relevant.
-   Organisation-sponsored service disclosure.
-   Research or outcomes-data consent, separately optional.

Consent must be granular. A client agreeing to counselling must not
automatically agree to recording, AI processing, marketing, testimonial
use or sharing with a church/employer.

## 5.5 Scheduling and appointment operations

The source describes existing self-booking. The operating system needs a
more complete scheduling layer.

-   Provider availability, buffers, breaks and working hours.
-   Multiple service durations and appointment types.
-   Recurring appointments.
-   Time-zone-aware booking and confirmation.
-   Calendar sync (Google/Outlook/Apple where supported).
-   Conflict detection and rescheduling.
-   Waitlists and cancellation slots.
-   Group session capacity.
-   Room/location management for in-person services.
-   Telehealth links and technical checks.
-   Provider leave and holiday rules.
-   Booking cut-off and minimum notice.
-   Deposit, full payment or invoice-based booking.
-   Appointment status: requested, confirmed, rescheduled, completed,
    cancelled, no-show.
-   Attendance record and late arrival handling.
-   Staff-created bookings and client self-bookings.
-   Automated reminders with privacy-safe content.

**Global time-zone requirement:** store timestamps consistently, display
in the user's selected time zone, preserve the provider's service time
zone for legal/contractual records, and test daylight-saving
transitions.

## 5.6 Secure notes and documentation

The source proposes AI-generated DAP, SOAP, BIRP and pastoral drafts.
Expand with documentation governance.

-   Configurable templates by provider category and jurisdiction.
-   Session date, duration, modality and participants.
-   Draft, signed, amended and locked states.
-   Addenda rather than silent edits after signing.
-   Attribution of author, reviewer and signature time.
-   Access-event audit trail.
-   Document attachments with malware scanning and access controls.
-   Retention schedules by record category and jurisdiction.
-   Legal hold and export workflows.
-   Separate records for each client in a couple/family engagement where
    required.
-   Supervisor access only with defined authority and appropriate
    consent/legal basis.
-   No broad staff access by default.

**AI note drafting controls:**

-   Explicit provider activation and appropriate client disclosure.
-   No recording by default.
-   Separate, revocable recording consent where recording is supported.
-   Visible source attribution: provider-entered notes,
    transcript-derived text or AI-generated suggestion.
-   Draft-only output; provider must verify every statement.
-   No fabricated observations, quotations, diagnoses or risk findings.
-   Confidence/uncertainty cues for transcription errors.
-   Redaction and correction before saving.
-   Model/vendor data-processing terms and retention settings.
-   No model training on client records.
-   Audit of AI use and human approval.
-   Safe fallback when the model is unavailable.
-   Configurable disablement by country, provider category or client.

The source's proposed "delete recordings after note signing" is a useful
default but is not sufficient as a universal retention rule. The product
needs a documented recording policy, deletion verification, failure
handling and jurisdiction-specific legal review.

## 5.7 Client portal and secure communication

A professional service needs a secure client-facing home.

-   Upcoming appointments and joining instructions.
-   Forms and consent status.
-   Invoices, receipts and payment methods.
-   Care-plan goals and homework.
-   Shared resources.
-   Secure messages, if enabled by the provider.
-   Session follow-up and next steps.
-   Progress summaries the provider has chosen to share.
-   Data access/export requests.
-   Communication preferences and consent controls.
-   Accessibility and language settings.

**Messaging rules:**

-   State expected response times.
-   Explain that messaging is not an emergency service.
-   Allow providers to disable asynchronous messaging.
-   Separate administrative messages from therapeutic communication.
-   Provide reporting/blocking and abuse controls.
-   Do not expose one client's information to another household member.
-   Keep marketing consent separate from service communications.

## 5.8 Care plans, goals and homework

Build on the source's CarePlan, CarePlanGoal, HomeworkAssignment and
HomeworkSubmission proposal.

-   Collaborative goals with review dates.
-   Intervention and activity library.
-   Provider-authored tasks and existing course activities.
-   Due dates, reminders and completion status.
-   Client reflections and attachments, with clear sharing permissions.
-   Goal review and plan revision history.
-   Couple/family-specific assignments.
-   Accessibility-friendly worksheets.
-   Download/print options.
-   Clear distinction between educational resources and clinical
    treatment.

Do not automatically treat missed homework as non-compliance or as a
clinical risk signal.

## 5.9 Assessments and outcomes

The source proposes PHQ-9, GAD-7, a Covenant Health Check and other
outcome tracking. This requires an instrument governance process.

For every instrument, maintain:

-   Name, owner and source.
-   Version and date.
-   Intended population and use.
-   Language/translation validation.
-   Scoring method and interpretation limits.
-   Commercial-use and reproduction rights.
-   Clinical review and approval.
-   Accessibility.
-   Whether the instrument is screening, monitoring or research.
-   Rules for risk response and escalation.
-   Review date and retirement status.

**Product capabilities:**

-   Assignment and schedule.
-   Client completion.
-   Scoring with tested calculations.
-   Provider review.
-   Longitudinal chart.
-   Missing-data indicators.
-   Client-friendly explanation.
-   Export and correction.
-   Risk routing where the instrument's approved protocol requires it.

A score is not a diagnosis. The platform must not imply that an outcome
score proves treatment efficacy or provider competence.

## 5.10 Billing, invoicing and practice finance

This is a major missing area in the original proposal. Providers need to
understand their actual business economics.

-   Quotes and invoices.
-   Deposits and payment plans.
-   Packages and session credits.
-   Retainers and recurring billing.
-   Discounts, scholarships and sliding-scale agreements.
-   Refunds, partial refunds and credits.
-   Cancellation and no-show charges with clear prior agreement.
-   Tax/VAT/GST fields and invoice numbering where applicable.
-   Currency display and settlement currency.
-   Platform fee breakdown.
-   Payout status and reconciliation.
-   Failed-payment recovery.
-   Chargeback/dispute workflow.
-   Provider downloadable statements.
-   Revenue by service, channel and period.
-   Outstanding balances and aged receivables.
-   Export to accounting software or CSV.

**Financial transparency:** show gross client payment, tax, payment
processing, marketplace fee, refunds/adjustments, currency conversion
and net provider payout as distinct line items. Never present gross
booking value as provider earnings.

Superbills and diagnosis/CPT fields must remain limited to eligible
providers and jurisdictions. They should not be presented as universally
usable insurance documents.

## 5.11 Practice operations

-   Business profile and contact information.
-   Locations and service areas.
-   Provider availability and capacity.
-   Policies and templates.
-   Staff onboarding/offboarding.
-   Secure document library.
-   Expense and revenue export.
-   Subscription and add-on management.
-   Data export and account closure.
-   Support and incident reporting.
-   Practice status and temporary closure.

------------------------------------------------------------------------

# 6. Suite B --- Growth Engine: detailed requirements

## 6.1 Marketplace conversion toolkit

A profile is a provider's storefront and should help a client make an
informed decision.

-   Verified credentials and clear scope labels.
-   Languages, time zones and service locations.
-   In-person, online and hybrid availability.
-   Areas of focus, with controlled taxonomy.
-   Provider introduction and approach.
-   Services, duration, price and inclusions.
-   Who the service is and is not suitable for.
-   Cancellation and refund policy.
-   Accessibility and accommodation information.
-   Introductory call option.
-   Packages and payment options.
-   Verified reviews with moderation and response rights.
-   Booking call to action.
-   Profile analytics: views, enquiries, booking conversion.

Avoid ranking providers solely by spend, paid boosts or conversion.
Sponsored placement must be clearly labelled and must not override
safety, eligibility or relevance.

## 6.2 Lead management and CRM

-   Lead capture from profile, embed, referral, event and campaign.
-   Source attribution and UTM tracking.
-   Consent timestamp and permitted contact channels.
-   Lead pipeline and task reminders.
-   Templates for response and follow-up.
-   Waitlist and referral-out workflow.
-   Conversion and loss reasons.
-   Duplicate detection.
-   Data retention and deletion for inactive leads.

## 6.3 Funnels and educational quizzes

Build on the source's Funnel, FunnelStep and Lead proposal.

-   Quiz templates with validated scoring only where appropriate.
-   Reflection and education quizzes clearly distinguished from clinical
    screeners.
-   Result pages with limitations and next steps.
-   Optional email capture after showing basic result where feasible.
-   Offer, course or introductory call.
-   Consent-aware follow-up.
-   Embeddable and shareable pages.
-   Analytics and A/B tests.
-   Abuse prevention and bot protection.

A quiz must not diagnose, predict a mental-health condition or imply
that a paid service is medically necessary.

## 6.4 Marketing automation

-   Email sequence builder.
-   Trigger rules: enquiry, booking, purchase, event registration,
    course completion or inactivity.
-   Consent and suppression lists.
-   Unsubscribe and preference centre.
-   Quiet hours and local-time delivery.
-   Bounce and complaint management.
-   Sender-domain authentication guidance.
-   Country-specific messaging compliance.
-   Audit history and campaign preview.
-   SMS only after applicable consent, registration and provider
    approval.

The source mentions CAN-SPAM and TCPA. These are not a complete global
compliance framework. The product needs a country-by-country messaging
matrix and must not assume US rules cover all markets.

## 6.5 Revenue diversification

Providers should be able to package their expertise in more than one
way:

-   One-to-one sessions.
-   Multi-session packages.
-   Monthly retainers or memberships.
-   Couples/family packages.
-   Group counselling or facilitated groups.
-   Workshops and intensives.
-   Courses and cohorts.
-   Downloadable workbooks and resources.
-   Webinars and events.
-   Organisation-funded programs.
-   Supervision and consultation, where qualified.
-   Referral partnerships, with lawful and transparent fee rules.

For every offer, support capacity limits, eligibility, delivery method,
refund terms, expiry, transferability and tax treatment.

## 6.6 Pricing and offer builder

-   Cost and time calculator.
-   Revenue target calculator.
-   Package pricing suggestions.
-   Discount and scholarship rules.
-   Sliding-scale capacity limits.
-   Currency-aware display.
-   Price history and effective dates.
-   Promotion codes and campaign tracking.
-   No deceptive countdowns or fake scarcity.
-   Clear disclosure of recurring charges and renewal dates.

AI may suggest prices based on provider-entered costs and market
information, but the provider makes the decision. Do not claim a
guaranteed income increase.

## 6.7 Content studio and publishing

Build on the existing blog/content agents described in the source.

-   Content calendar.
-   Brand voice and audience profile.
-   Draft blog, newsletter, social copy and video scripts.
-   Course and workshop promotion.
-   Repurpose provider-authored material.
-   Review, approval and scheduling.
-   Copyright and source checks.
-   Claims review for health-related content.
-   Image rights and consent checks.
-   Analytics by content and conversion source.

AI-generated content must not fabricate credentials, testimonials,
client stories, evidence or clinical claims.

## 6.8 Workshops, groups and cohorts

-   Event pages and registration.
-   Paid/free seats and scholarships.
-   Capacity, waitlist and attendance.
-   Group consent and confidentiality expectations.
-   Facilitator permissions.
-   LiveKit room integration.
-   Replay controls and separate recording consent.
-   Resource distribution.
-   Cohort messaging.
-   Completion records and certificates where appropriate.
-   Refund and cancellation policy.
-   Post-event feedback.

Group confidentiality cannot be guaranteed by software; the platform
must explain this limitation and provide group agreements and moderation
tools.

## 6.9 Referral network

-   Provider directory and referral eligibility.
-   Specialty, language, location and availability filters.
-   Referral reason with minimum necessary information.
-   Client consent before identifiable information is transferred.
-   Referral acceptance/decline and status tracking.
-   Warm handoff and secure communication.
-   No-show/failed referral follow-up.
-   Conflict-of-interest disclosure.
-   Transparent referral fee policy, where lawful.
-   No payment for referrals where prohibited by professional rules or
    law.

The receiving provider should see only information the client authorised
and that is necessary to assess the referral.

## 6.10 Reputation and reviews

This is missing from the original plan and is critical to marketplace
trust.

-   Reviews only from verified service interactions.
-   No requirement that clients leave positive reviews.
-   No incentives tied to positive sentiment.
-   Provider response with privacy-safe templates.
-   Reporting, moderation and appeal process.
-   Anti-retaliation protections.
-   Fraud and manipulation detection.
-   No public disclosure of sensitive treatment details.
-   Separate review of platform experience from clinical outcome.
-   Clear policy for removing abusive, identifying or fabricated
    content.

## 6.11 Growth analytics

-   Profile views → enquiry → booking → paid engagement funnel.
-   Lead response time.
-   Booking conversion.
-   Revenue by offer and channel.
-   Repeat booking and retention.
-   Package utilisation.
-   Group/event occupancy.
-   Cancellation and no-show rates.
-   Campaign performance.
-   Client acquisition cost where trackable.
-   Net revenue after fees and refunds.
-   Capacity utilisation and unfilled availability.

Analytics should help providers improve their business without turning
clients into opaque behavioural scores.

------------------------------------------------------------------------

# 7. Suite C --- Trust, Quality & Professional Development

## 7.1 Global provider verification

A global marketplace cannot use a single "approved coach" switch as its
entire trust model.

Create a credential registry with:

-   Legal name and identity verification status.
-   Public professional name.
-   Provider category.
-   Credential name and level.
-   Issuing body.
-   Registration/licence number, stored securely.
-   Country and jurisdiction.
-   Scope and restrictions.
-   Issue and expiry dates.
-   Verification source and date.
-   Insurance status where required.
-   Verification reviewer and evidence.
-   Re-verification schedule.
-   Suspended, expired, under-review and revoked states.

Do not expose private identity documents or registration details
publicly unless required and lawful. Display a clear, human-readable
verification explanation.

## 7.2 Jurisdiction and scope engine

For each provider-service-country combination, determine whether the
provider may:

-   Advertise the service.
-   Accept clients located in that jurisdiction.
-   Deliver remotely or in person.
-   Use a protected professional title.
-   Perform assessments or diagnosis.
-   Provide clinical treatment.
-   Issue insurance documentation.
-   Supervise another provider.

This should be a rules-and-review system, not an AI guess.

If MyVow cannot verify whether a service is lawful in a jurisdiction,
restrict the relevant booking or route it for manual review rather than
implying approval.

## 7.3 Credential lifecycle

-   Expiry reminders.
-   Renewal upload and review.
-   Automatic restriction when mandatory credentials expire.
-   Grace periods only where policy and law allow.
-   Continuing education tracking.
-   Complaint or disciplinary status review.
-   Credential appeal.
-   Audit trail.
-   Public badge updates.

## 7.4 Code of conduct and complaints

-   Provider and client codes of conduct.
-   Report a concern from profile, booking or session.
-   Separate urgent safety report from ordinary service complaint.
-   Acknowledgement and response-time standards.
-   Triage, investigation and evidence handling.
-   Conflict-of-interest management.
-   Interim restrictions where justified.
-   Outcome communication.
-   Appeal process.
-   Repeat-offender controls.
-   Whistleblower and staff escalation route.

## 7.5 Supervision and consultation

-   Supervisor credential verification.
-   Supervision agreement.
-   Booking and payment.
-   Case consultation with de-identification by default.
-   Secure case materials only where necessary and authorised.
-   Supervision log and attendance.
-   Supervisor review notes.
-   Conflict-of-interest checks.
-   Capacity and workload limits.
-   Escalation when a supervisee is practising outside scope.

Supervision is not a substitute for employer oversight, statutory
supervision or required professional registration.

## 7.6 Training and continuing professional development

-   Learning paths by provider category.
-   Competency-based assessments.
-   Practical exercises and scenario review.
-   Attendance and completion evidence.
-   Trainer qualifications.
-   Certificate verification page.
-   Renewal/recertification.
-   CPD/CE records with jurisdiction-specific labels.
-   Training version history.
-   Learner appeals and remediation.

A MyVow certificate must always be described as a MyVow-issued
credential unless formally recognised by the relevant external
authority.

------------------------------------------------------------------------

# 8. Suite D --- Church & Organisation Suite

The source's church suite is a strong vertical wedge. Expand the model
so it can also support approved nonprofits, employers and community
organisations without mixing their data or authority.

## 8.1 Organisation administration

-   Organisation profile and verified administrators.
-   Multiple branches/sites.
-   Roles: owner, administrator, care coordinator, team lead, helper,
    finance and auditor.
-   Seat allocation and removal.
-   Staff/volunteer onboarding.
-   Policy acknowledgement.
-   Billing, invoices and renewals.
-   Data retention and closure.
-   Organisation-level audit log.

## 8.2 Care request and triage

Build on CareRequest, CareAssignment and CareTeamMember.

-   Request categories and minimal information capture.
-   Consent and confidentiality explanation.
-   Priority and escalation rules.
-   Assignment to trained helper or qualified provider.
-   Referral acceptance and completion.
-   Waitlist and capacity.
-   Follow-up and closure.
-   Incident escalation.
-   Restricted access based on role and need-to-know.
-   Aggregate reporting with minimum cohort thresholds.

A church administrator must not automatically gain access to counselling
notes simply because the church pays for a seat or program.

## 8.3 Organisation-funded care

-   Sponsored sessions or vouchers.
-   Eligibility and funding limits.
-   Client choice of eligible provider.
-   Provider reimbursement and reconciliation.
-   Privacy-preserving utilisation reports.
-   Fraud and duplicate-claim controls.
-   Clear separation between payer and clinical record access.

## 8.4 Covenant Ready and premarital programs

Keep the source's Covenant Ready proposal, but add:

-   Program version and facilitator guide.
-   Couple consent and participant-specific privacy.
-   Readiness assessment limitations.
-   Escalation when the couple needs specialist support.
-   Facilitator training and eligibility.
-   Completion and attendance.
-   Accessibility and translation.
-   Licensing terms for churches and independent providers.
-   Annual content review.

## 8.5 Care-team training and boundaries

-   Role-based training.
-   Confidentiality and safeguarding.
-   Mandatory reporting education by jurisdiction.
-   Referral and crisis recognition.
-   Supervision and case consultation.
-   Renewal and removal of access.
-   No clinical permissions merely because a person completed lay
    training.

## 8.6 Organisation reporting

Only show what the organisation is entitled to see.

-   Requests received and resolved.
-   Referral completion.
-   Program enrolment and completion.
-   Service capacity.
-   Spend and funded-session utilisation.
-   Training completion.
-   Aggregate satisfaction where privacy thresholds are met.

Do not expose identifiable health, relationship or counselling data in
church, employer or sponsor dashboards.

------------------------------------------------------------------------

# 9. Suite E --- Healing & Empowerment

The source proposes guided programs and a Healer-to-Helper ladder. This
can expand supply and access, but it is also one of the highest-risk
parts of the strategy.

## 9.1 Guided programs

Potential program areas from the source:

-   After betrayal.
-   Healing from divorce.
-   Grief and loss.
-   Anxiety and worry.
-   Anger and conflict.
-   Single parenting.
-   Support for people affected by pornography-related relationship
    concerns.

For each program, define:

-   Intended audience and exclusions.
-   Educational or therapeutic status.
-   Clinical/safeguarding review.
-   Learning objectives.
-   Content owner and review date.
-   Accessibility and translations.
-   Moderation and peer-room rules.
-   Risk screening and escalation.
-   Referral options.
-   Outcome measures and limitations.
-   Refund and completion policy.

Do not imply that a self-paced program is a substitute for therapy or
crisis care. Do not promise healing or a specific outcome.

## 9.2 Peer-support model

Peer support should be designed around boundaries, not just course
completion.

-   Eligibility assessment.
-   Clear role description.
-   Training and competency checks.
-   Code of conduct.
-   Supervision and support.
-   Maximum caseload and availability.
-   Session templates and referral protocol.
-   Prohibited activities and claims.
-   Complaints and safeguarding process.
-   Periodic renewal.
-   Suspension and removal pathway.

The original six-month stability criterion and other entry rules should
be treated as proposals requiring expert review, not universal clinical
rules. Avoid collecting unnecessary sensitive health history to
determine eligibility.

## 9.3 Healer-to-Helper ladder

Retain the source's staged concept, but separate training completion
from permission to provide services.

  -----------------------------------------------------------------------
  Level             Proposed role     Permitted         Required controls
                                      activity          
  ----------------- ----------------- ----------------- -----------------
  Level 1 --- Peer  Trained volunteer Moderated peer    Competency check,
  Supporter         or peer           rooms and         code of conduct,
                    facilitator       approved          supervision,
                                      non-clinical      safeguarding and
                                      support           escalation
                                      activities        

  Level 2 --- MyVow Paid non-clinical Clearly labelled  Identity checks,
  Peer Coach        support provider, peer coaching     references where
                    if approved       within a narrow   appropriate,
                                      scope             background
                                                        screening where
                                                        lawful,
                                                        practicum,
                                                        supervisor
                                                        approval, scope
                                                        restrictions

  Level 3 --- Peer  Approved          Supervision and   Additional
  Supervisor /      supervisor of the training within   experience,
  Trainer           MyVow             the MyVow scheme  observed
                    peer-support                        competence,
                    program                             ongoing review
                                                        and conflict
                                                        controls
  -----------------------------------------------------------------------

The source's proposed prices (\$197, \$697 + \$99/month, and \$1,497)
are commercial hypotheses. Test willingness to pay and learner outcomes
before committing.

A peer credential is not a professional licence. The product must not
use labels or marketplace design that could cause a reasonable client to
confuse peer support with licensed counselling.

## 9.4 Risk and referral

-   Clear eligibility and exclusion criteria.
-   Human-reviewed escalation protocol.
-   Immediate access to local emergency/crisis information where
    appropriate.
-   Warm referral to qualified services.
-   No peer handling of cases outside their scope.
-   No automated clinical diagnosis or risk clearance.
-   Supervision and incident review.
-   Documented handoff and closure.

------------------------------------------------------------------------

# 10. Global readiness: essential missing work

The original plan is ambitious but still assumes too much from a
US-centric SaaS model. "Global" must be an explicit product workstream.

## 10.1 Country launch framework

Do not launch every country at once. Create a launch-readiness checklist
for each country.

For each market, assess:

-   Whether the platform may operate and process payments.
-   Provider titles and protected professional activities.
-   Rules for remote counselling and cross-border service.
-   Professional registration and verification sources.
-   Telehealth consent and record requirements.
-   Privacy and data protection.
-   Data residency and international transfers.
-   Mandatory reporting and safeguarding obligations.
-   Advertising and health-claims rules.
-   Consumer protection, refunds and subscriptions.
-   Tax, VAT/GST and invoicing.
-   Payment provider and payout availability.
-   Messaging rules.
-   Local crisis and emergency pathways.
-   Language and accessibility requirements.
-   Local support and dispute resolution.

**Launch recommendation:** start with a limited number of markets where
MyVow can verify providers, lawfully process payments and support
incident escalation. Expand only after a documented country approval.

## 10.2 Cross-border service eligibility

A provider's home country is not necessarily the only relevant
jurisdiction. For remote services, the client's location may trigger
additional rules.

At booking and before service delivery:

-   Capture the client's relevant location at the level needed for
    eligibility and emergency planning.
-   Check provider-service-jurisdiction permission.
-   Show restrictions before payment.
-   Reconfirm location when required.
-   Provide a clear block or referral path if the service is not
    permitted.
-   Maintain a versioned decision record.

Do not let a provider bypass restrictions by changing profile location
or selecting a generic "international" setting.

## 10.3 Privacy, security and data governance

Build a data inventory and classification model.

**Data classes:**

-   Public profile and marketing data.
-   Account and identity data.
-   Financial and transaction data.
-   Ordinary service administration data.
-   Sensitive counselling/health data.
-   Safeguarding and incident data.
-   Organisation-level aggregate data.

**Required controls:**

-   Data minimisation and purpose limitation.
-   Encryption in transit and at rest.
-   Envelope encryption for highly sensitive records.
-   Role- and attribute-based access.
-   Tenant isolation.
-   Least privilege and time-limited support access.
-   MFA for providers and administrators.
-   Session/device management.
-   Immutable audit logs for sensitive access.
-   Secure key management and rotation.
-   Backups and tested restoration.
-   Retention and verified deletion.
-   Data export and portability.
-   Vendor/subprocessor inventory and agreements.
-   Breach detection, response and notification process.
-   Penetration testing and vulnerability management.
-   Secure development lifecycle and dependency scanning.

Encryption alone does not establish compliance. Legal basis, access
controls, vendor contracts, operational processes and breach response
also matter.

## 10.4 Minors and vulnerable adults

The product needs explicit policy before accepting minors or serving
vulnerable populations.

-   Age and guardian workflow appropriate to jurisdiction.
-   Minor assent and parent/guardian consent where required.
-   Confidentiality boundaries explained to both.
-   Safe contact and notification preferences.
-   Guardian access limited by law and policy.
-   Safeguarding reporting and escalation.
-   Provider eligibility requirements.
-   Age-appropriate content and moderation.
-   No direct marketing to minors without appropriate legal basis and
    safeguards.

If these controls are not ready, restrict the relevant services and
audiences at launch.

## 10.5 Accessibility and inclusion

-   WCAG-aligned design and testing.
-   Keyboard navigation and screen-reader support.
-   Captions and transcripts for educational content.
-   Adjustable text and contrast.
-   Plain-language consent.
-   Low-bandwidth mode.
-   Mobile-first client experience.
-   Language and locale support.
-   Culturally appropriate content review.
-   Clear accommodation and accessibility information on provider
    profiles.

## 10.6 Localization

-   Translation management, not hard-coded strings.
-   Locale-specific date, time, number and currency formatting.
-   Right-to-left support where needed.
-   Local payment methods.
-   Local invoice/tax fields.
-   Country-specific policy templates.
-   Local support and crisis information.
-   Human review of translations for consent, safety and clinical
    language.

------------------------------------------------------------------------

# 11. Monetisation and pricing architecture

The source's proposed coach plans are a useful starting hypothesis.
Pricing should be validated with interviews, conversion tests and
provider economics.

## 11.1 Proposed coach plans

  ------------------------------------------------------------------------------
  Plan              Proposed price Target        Illustrative      Marketplace
                                                 capabilities      fee
  ------------- ------------------ ------------- ----------------- -------------
  Starter                     Free New or        Profile, booking, Standard fee
                                   part-time     basic offers,     
                                   provider      limited client    
                                                 workspaces, basic 
                                                 admin and limited 
                                                 AI drafts         

  Pro                \$49/month or Working solo  Full practice     Standard less
                        \$470/year provider      workflow, forms,  5 percentage
                                                 notes, care       points,
                                                 plans,            subject to
                                                 assessments where margin test
                                                 eligible,         
                                                 reminders and     
                                                 finance reports   

  Growth             \$99/month or Provider      Pro plus funnels, Standard less
                        \$950/year building a    nurture, content, 8 percentage
                                   brand         workshops,        points,
                                                 referrals and     subject to
                                                 advanced          margin test
                                                 analytics         

  Group           \$39/seat/month, Team or       Shared            Negotiated or
  Practice          3-seat minimum practice      administration,   defined team
                                                 role controls,    rate
                                                 supervisor        
                                                 workflows,        
                                                 consolidated      
                                                 billing and team  
                                                 analytics         
  ------------------------------------------------------------------------------

**Important pricing correction:** "5 points" and "8 points" must be
defined as percentage points of the platform fee, not a 5% or 8%
relative discount. The exact calculation, minimum fee floor and excluded
payment costs must be visible.

## 11.2 Additional revenue streams

-   AI usage packs.
-   SMS credits.
-   Additional storage, subject to privacy controls.
-   Extra team seats.
-   Premium verification or administrative services only where fair and
    lawful.
-   Workshop and cohort transaction fees.
-   Course sales fees.
-   Organisation licences.
-   Sponsored-care administration fees, transparently disclosed.
-   Training and CPD programs.
-   Supervision marketplace fees.
-   Optional website/domain tools.

Do not charge extra for core safety, essential security, consent
withdrawal, data export rights or legally required client access.

## 11.3 Pricing principles

-   Show monthly and annual totals clearly.
-   Disclose renewal, cancellation and refund rules.
-   Avoid hidden usage charges.
-   Give usage warnings before overage.
-   Do not interrupt a live care session because an AI quota is
    exhausted.
-   Keep critical safety pathways available even when an account is
    overdue.
-   Make downgrade behaviour explicit.
-   Preserve client access to records and necessary service information
    after a provider downgrades.
-   Avoid using lower platform fees to encourage inappropriate volume or
    rushed care.

## 11.4 Unit economics

Track the economics of each plan and service.

-   Subscription revenue per provider.
-   Marketplace net take rate.
-   Payment processing costs.
-   AI and transcription cost per active provider/client.
-   Messaging and storage costs.
-   Support cost.
-   Refund and chargeback rate.
-   Provider acquisition cost.
-   Provider activation and retention.
-   Gross margin by plan and country.
-   Contribution margin after incentives and boosts.

The source's example that a Pro provider billing \$2,000/month could
save \$100 at a 5-point fee reduction is illustrative only. It depends
on the actual baseline fee, eligible transaction volume, exclusions and
plan price. Build a live fee-savings calculator using the provider's
actual eligible volume.

------------------------------------------------------------------------

# 12. Marketplace trust, safety and client protection

## 12.1 Provider quality lifecycle

1.  Application.
2.  Identity verification.
3.  Credential and jurisdiction review.
4.  Scope-of-practice approval.
5.  Profile and offer review.
6.  Policy and safeguarding attestation.
7.  Activation.
8.  Ongoing expiry and quality monitoring.
9.  Complaint or incident review.
10. Renewal, restriction, suspension or removal.

## 12.2 Crisis and emergency handling

The source says existing risk answers route to the safety pipeline.
Expand this into a platform-wide protocol.

-   Define what the platform can and cannot do in an emergency.
-   Display local emergency resources based on relevant location where
    possible.
-   Explain that MyVow is not a 24/7 emergency response service unless a
    separately staffed service is actually operated.
-   Ensure risk signals from forms, assessments, messages and AI
    workflows reach the appropriate human process.
-   Avoid false assurances that an automated system has "cleared" a
    client as safe.
-   Define escalation ownership, response-time targets and out-of-hours
    handling.
-   Record actions and access in an incident log.
-   Test the crisis flow regularly with qualified reviewers.
-   Keep essential safety routing independent of subscription tier.

## 12.3 Abuse, harassment and platform misuse

-   Report and block controls.
-   Provider/client conduct policies.
-   Anti-harassment controls in messaging and groups.
-   Fraud and impersonation detection.
-   Threat and exploitation escalation.
-   Moderator tooling with least-privilege access.
-   Evidence preservation rules.
-   Appeal and reinstatement process.

## 12.4 AI governance

Create an AI inventory and approval process for every agent.

For each use case document:

-   Purpose and prohibited uses.
-   Data inputs and sensitivity.
-   Consent/legal basis.
-   Model and vendor.
-   Retention and training terms.
-   Evaluation and known failure modes.
-   Human reviewer.
-   Logging and audit.
-   Incident and rollback plan.
-   Country availability.
-   User-facing disclosure.

Prohibited or restricted uses should include autonomous diagnosis,
treatment decisions, risk clearance, provider credential approval,
client eligibility decisions based solely on inferred sensitive traits,
and fabricated clinical records.

------------------------------------------------------------------------

# 13. Data model and technical architecture additions

The original plan names several models. The following additions are
proposed; they should be reconciled with the existing Prisma schema
before implementation.

## 13.1 Core practice models

-   `ClientWorkspace`
-   `ClientWorkspaceMember`
-   `ClientRelationship`
-   `ClientTimelineEvent`
-   `ClientTask`
-   `ClientCommunicationPreference`
-   `CoachForm`
-   `CoachFormVersion`
-   `CoachFormResponse`
-   `ConsentRecord`
-   `ConsentPurpose`
-   `ConsentWithdrawal`
-   `SessionNote`
-   `SessionNoteAddendum`
-   `SessionDocument`
-   `CarePlan`
-   `CarePlanGoal`
-   `HomeworkAssignment`
-   `HomeworkSubmission`
-   `AssessmentInstrument`
-   `AssessmentInstrumentVersion`
-   `AssessmentAssignment`
-   `AssessmentResult`
-   `AppointmentAttendance`
-   `ClientReferral`

## 13.2 Growth and commerce models

-   `Lead`
-   `LeadSource`
-   `LeadActivity`
-   `Funnel`
-   `FunnelStep`
-   `Sequence`
-   `SequenceStep`
-   `SequenceEnrollment`
-   `CampaignConsent`
-   `Workshop`
-   `WorkshopSeat`
-   `Cohort`
-   `CohortEnrollment`
-   `Referral`
-   `Review`
-   `ReviewModeration`
-   `OfferVersion`
-   `CouponRedemption`
-   `Invoice`
-   `InvoiceLine`
-   `Refund`
-   `PayoutReconciliation`
-   `ProviderStatement`

## 13.3 Trust and organisation models

-   `ProviderCredential`
-   `CredentialEvidence`
-   `CredentialVerification`
-   `ProviderJurisdiction`
-   `ProviderServicePermission`
-   `ProviderInsuranceRecord`
-   `ProviderPolicyAttestation`
-   `ProviderComplaint`
-   `ProviderInvestigation`
-   `ProviderRestriction`
-   `SupervisionAgreement`
-   `SupervisionSession`
-   `CPDRecord`
-   `CareRequest`
-   `CareAssignment`
-   `CareTeamMember`
-   `OrganisationLocation`
-   `OrganisationRole`
-   `OrganisationSeatGrant`
-   `SponsoredCareFund`
-   `SponsoredCareClaim`
-   `SafeguardingIncident`
-   `IncidentAction`
-   `CountryLaunchApproval`

## 13.4 Platform-wide technical requirements

-   Centralised entitlement checks; no feature gating scattered through
    UI code.
-   Centralised jurisdiction and provider-scope checks.
-   Tenant-aware data access.
-   Consistent audit event schema.
-   Idempotent payment, webhook and notification handling.
-   Transactional outbox for critical events.
-   Retry and dead-letter handling for background jobs.
-   Rate limiting and abuse protection.
-   Observability: logs, metrics, traces and alerting.
-   Feature flags and country-level rollout.
-   Backward-compatible migrations.
-   Data export and retention jobs.
-   Automated permission tests.
-   Disaster recovery and restore drills.
-   Documented service-level objectives for booking, payments, messaging
    and critical safety flows.

## 13.5 Event-driven workflow

Use explicit domain events for major transitions, for example:

-   `LeadCreated`
-   `BookingRequested`
-   `BookingConfirmed`
-   `PaymentSucceeded`
-   `ConsentCompleted`
-   `SessionCompleted`
-   `NoteSigned`
-   `CarePlanUpdated`
-   `ReferralAccepted`
-   `CredentialExpiring`
-   `CredentialExpired`
-   `ComplaintOpened`
-   `SafeguardingIncidentCreated`

Events should trigger notifications and analytics without putting
sensitive note content or assessment answers into general-purpose event
payloads.

------------------------------------------------------------------------

# 14. Internal administration and support tools

The original plan focuses on provider-facing features. MyVow also needs
an internal operations console.

-   Provider application and verification queue.
-   Credential expiry and review queue.
-   Country/service eligibility administration.
-   Payment and payout reconciliation.
-   Refund and chargeback console.
-   Subscription and entitlement support.
-   AI usage and cost monitoring.
-   Abuse, complaint and safeguarding queues with strict access.
-   Data subject request workflow.
-   Security incident workflow.
-   Content and instrument review.
-   Feature flag and country rollout controls.
-   Support impersonation only through audited, time-limited,
    consent-aware access.
-   Audit log search for authorised staff.
-   Operational dashboards and escalation ownership.

Support staff should not be able to casually open counselling notes.
Sensitive access requires a documented purpose, elevated permission,
logging and review.

------------------------------------------------------------------------

# 15. Product analytics and success metrics

## 15.1 North-star metric

**Monthly completed paid engagements delivered by verified,
appropriately eligible providers**, paired with safety and quality
guardrails.

This is more meaningful than total sign-ups or gross marketplace value
alone.

## 15.2 Provider economic metrics

-   Provider activation rate.
-   Time from approval to first paid booking.
-   Monthly net provider earnings through MyVow.
-   Percentage of active providers earning each month.
-   Revenue per active provider.
-   Repeat booking rate.
-   Package and retainer renewal.
-   Revenue diversification by product type.
-   Admin hours saved, measured through research and surveys.
-   Provider retention and plan upgrades.
-   Provider satisfaction and support burden.

## 15.3 Marketplace metrics

-   Search-to-profile click-through.
-   Profile-to-enquiry conversion.
-   Enquiry response time.
-   Enquiry-to-booking conversion.
-   Booking completion.
-   Cancellation and no-show rates.
-   Time to suitable referral.
-   Client repeat use.
-   Client satisfaction with process and access.

## 15.4 Trust and safety guardrails

-   Credential verification completion and expiry rate.
-   Complaints per 1,000 engagements.
-   Time to acknowledge and resolve reports.
-   Confirmed scope violations.
-   Privacy/security incidents.
-   Unauthorised access attempts.
-   Crisis workflow test pass rate.
-   Referral completion for out-of-scope cases.
-   AI draft correction/rejection rate.
-   Client consent withdrawal completion time.

Do not set targets that incentivise suppressing reports or discouraging
complaints.

## 15.5 Financial metrics

-   Subscription MRR/ARR.
-   Marketplace GMV and net revenue.
-   Net take rate.
-   Gross margin by plan and country.
-   Payment failure and chargeback rates.
-   Refund rate.
-   AI cost per active provider.
-   Support cost per provider.
-   CAC and payback period.
-   Logo churn and revenue churn.

## 15.6 Measurement rules

-   Define every metric and its denominator.
-   Separate gross from net revenue.
-   Exclude test and fraudulent transactions.
-   Avoid exposing small cohorts.
-   Do not compare provider outcomes without case-mix and sample-size
    safeguards.
-   Keep operational metrics separate from clinical outcome claims.

------------------------------------------------------------------------

# 16. Revised delivery plan and sequencing

The original plan proposes Slices 25--36. Keep its incremental branch/PR
discipline, but add prerequisite foundations and reorder work around a
usable end-to-end practice journey.

## 16.1 Recommended phases

### Phase 0 --- Product, risk and architecture foundation

Before broad feature development:

-   Audit current repository and existing models.
-   Map all provider roles and current entitlements.
-   Define country-one launch scope.
-   Define provider verification and scope policy.
-   Complete data inventory and threat model.
-   Define consent, retention and AI governance.
-   Define payment ledger and fee calculation.
-   Establish product analytics baseline.
-   Confirm support and safeguarding operating model.

**Exit gate:** product, engineering, legal/privacy and
clinical/safeguarding owners sign off on the initial market and service
scope.

### Phase 1 --- Minimum sellable Practice OS

Build the smallest complete workflow that a real provider can use daily:

1.  Coach plans and entitlements.
2.  Client workspace and lead-to-client pipeline.
3.  Intake, disclosures and consent.
4.  Scheduling improvements and reminders.
5.  Session notes without recording as the default.
6.  Client portal and secure resource sharing.
7.  Billing, receipts and provider statements.
8.  Basic practice analytics.

**Exit gate:** a pilot cohort can manage enquiry through completed paid
engagement and follow-up without relying on spreadsheets for core
workflow.

### Phase 2 --- Care delivery and growth

-   Assessments and outcome tracking after instrument governance.
-   Care plans and homework.
-   AI note drafting and session briefs after privacy/vendor review.
-   Funnels and email sequences.
-   Workshops and cohorts.
-   Content studio.
-   Referral network.
-   Reputation and review management.

**Exit gate:** providers show measurable improvement in workflow
completion, lead conversion or revenue diversification without
unacceptable safety/privacy regressions.

### Phase 3 --- Trust, teams and organisations

-   Credential lifecycle and jurisdiction engine.
-   Complaints and provider quality operations.
-   Group practice and supervision.
-   Church/organisation care suite.
-   Sponsored care.
-   CPD and training records.

Some Trust foundations must be delivered in Phase 0/1; this phase
expands the full operational product.

### Phase 4 --- Healing and peer-support expansion

-   Guided programs with clinical/safeguarding review.
-   Moderated peer rooms.
-   Peer supporter training.
-   Practicum and supervision.
-   Restricted peer-coach listings.

**Exit gate:** the peer-support model has an approved scope, supervision
capacity, incident response and audited referral pathways.

### Phase 5 --- Country expansion

-   Add one country at a time.
-   Complete country launch checklist.
-   Verify payment, tax, data and professional rules.
-   Add language and local support.
-   Run a controlled pilot.
-   Review incidents and provider/client feedback before scaling.

## 16.2 Proposed slice map

  ----------------------------------------------------------------------------------
  Slice             Scope                 Key deliverable    Dependency / gate
  ----------------- --------------------- ------------------ -----------------------
  25                Coach plans and       Plan model, Stripe Audit current
                    entitlements          products, fee      subscription and
                                          calculation, usage role-floor behaviour
                                          meter              

  26                Client workspace      CRM, pipeline,     Consent and access
                                          relationship       model
                                          links, timeline    

  27                Forms and consent     Builder, immutable Legal templates and
                                          versions,          versioning
                                          disclosures,       
                                          e-sign             

  28                Scheduling operations Time zones,        Existing booking audit
                                          waitlists,         
                                          attendance,        
                                          calendar sync      
                                          improvements       

  29                Billing and finance   Invoices, refunds, Ledger and country
                                          statements,        payment rules
                                          reconciliation     

  30                Notes and documents   Secure notes,      Retention, encryption
                                          signatures,        and access review
                                          addenda, documents 

  31                Client portal and     Portal, homework,  Client permissions and
                    care plans            resource sharing   notification privacy

  32                Assessments           Instrument         Licensing and clinical
                                          registry, scoring, governance
                                          charts and routing 

  33                AI practice assistant Note drafts,       Vendor review, consent
                                          session briefs,    and evaluation
                                          admin assistant    

  34                Growth CRM            Leads, funnels,    Messaging compliance
                                          sequences and      
                                          campaign consent   

  35                Content and commerce  Content studio,    Payments and content
                                          workshops, cohorts review
                                          and offer tools    

  36                Analytics and         Practice           Metric definitions and
                    reputation            analytics, reviews privacy thresholds
                                          and outcomes       
                                          safeguards         

  37                Trust foundation      Credentials,       Country-one policy and
                                          jurisdiction,      operations
                                          complaints and     
                                          restrictions       

  38                Group practice and    Seats, caseload,   Role and access model
                    supervision           supervisor queue   
                                          and logs           

  39                Church/organisation   Care requests,     Organisation privacy
                    suite                 organisation       model
                                          roles, sponsored   
                                          care               

  40                Healing programs      Program framework  Clinical/safeguarding
                                          and moderated      approval
                                          rooms              

  41                Peer-support ladder   Training,          Supervision capacity
                                          practicum, scope   and incident process
                                          controls and       
                                          supervision        

  42+               Country expansion     Country-specific   Formal country approval
                                          launch packs       
  ----------------------------------------------------------------------------------

This is a proposed re-sequencing, not a claim that existing branches or
slices have been created.

## 16.3 Definition of done for every slice

-   Product acceptance criteria and user stories.
-   Threat/privacy review proportional to data sensitivity.
-   Zod validation and server-side ownership checks.
-   Role, scope and jurisdiction checks.
-   Audit events for sensitive actions.
-   Unit, integration and end-to-end tests.
-   Permission-negative tests.
-   Accessibility checks.
-   Mobile and low-bandwidth checks.
-   Error, retry and idempotency handling.
-   Analytics events and metric definitions.
-   Admin/support runbook.
-   Migration and rollback plan.
-   Documentation and release notes.
-   Feature flag and staged rollout.
-   No hard-coded prices or entitlements.
-   AI only through approved agent infrastructure; output is draft-only
    where applicable.

------------------------------------------------------------------------

# 17. Risks and mitigations

  -----------------------------------------------------------------------
  Risk                    Why it matters          Mitigation
  ----------------------- ----------------------- -----------------------
  Global regulatory       Provider and telehealth Launch-country matrix,
  complexity              rules differ by         scope engine, manual
                          jurisdiction            review and controlled
                                                  expansion

  Provider                Clients may confuse     Credential
  misrepresentation       coaching, pastoral      verification, clear
                          care, peer support and  labels,
                          clinical therapy        service-specific
                                                  permission and
                                                  enforcement

  Sensitive data exposure Notes, forms and        Data minimisation,
                          assessments are highly  encryption, least
                          sensitive               privilege, audit,
                                                  retention and incident
                                                  response

  AI fabrication or       Incorrect notes or      Draft-only AI, human
  overreach               advice can harm clients sign-off, evaluation,
                                                  provenance and
                                                  prohibited-use policy

  Insufficient crisis     A risk flag without a   Clear service limits,
  operations              staffed response can    local pathways,
                          create false            escalation ownership
                          reassurance             and tested runbooks

  Peer-support scope      Lived experience or a   Narrow permissions,
  creep                   platform certificate    supervision, clear
                          may be mistaken for     labels and strict
                          clinical competence     referral rules

  Marketplace pay-to-win  Paid boosts may         Sponsored labels,
                          undermine trust and     quality floors and
                          relevance               ranking audits

  Poor provider adoption  Providers may not       Import/export,
                          migrate from existing   onboarding, templates,
                          tools                   integrations and
                                                  measurable time savings

  Weak unit economics     AI, messaging, support  Usage metering, margin
                          and payment costs can   dashboards and
                          overwhelm subscription  plan-level cost reviews
                          revenue                 

  Payment and FX          Payouts, refunds, taxes Country-by-country
  complexity              and currency conversion payment launch and
                          vary by country         transparent ledger

  Organisation privacy    Payers may expect       Strict payer/record
  leakage                 access to sensitive     separation and
                          care data               aggregate thresholds

  Instrument licensing    Some measures cannot be Instrument registry,
  issues                  commercially reproduced rights review and
                          freely                  MyVow-owned
                                                  alternatives

  Reputation abuse        Reviews can expose      Verified reviews,
                          sensitive details or be moderation, appeal and
                          manipulated             anti-retaliation policy

  Scope expansion         Too many suites at once Phase gates, narrow MVP
  overload                can delay the core      and evidence-based
                          value                   sequencing
  -----------------------------------------------------------------------

------------------------------------------------------------------------

# 18. Open decisions requiring owner approval

The original source lists seven decisions. Expand the decision register:

## Product and market

-   Which country is the first launch market?
-   Which provider categories are permitted at launch?
-   Is MyVow initially a faith-based marketplace with broader support
    categories, or a broader counsellor marketplace with optional
    faith-integrated services?
-   Which service types are explicitly out of scope?
-   Will minors be supported at launch? If not, how will the product
    restrict and communicate this?
-   Which languages and currencies are required for the first market?

## Commercial

-   Approve or revise Starter, Pro, Growth and Group Practice prices.
-   Confirm baseline marketplace fee and exact percentage-point
    discounts.
-   Define minimum platform fee and exclusions.
-   Decide which add-ons are available at launch.
-   Set refund, cancellation and payout policies.
-   Decide whether organisations can sponsor sessions.
-   Confirm whether subscription discounts apply to all provider service
    categories.

## Trust and clinical governance

-   Who owns provider credential approval?
-   Which credentials and issuing bodies are accepted in each launch
    country?
-   Who approves clinical instruments and program content?
-   What are the minimum insurance requirements, if any?
-   What is the complaints and disciplinary process?
-   What is the supervision requirement for each peer-support level?
-   What are the out-of-hours crisis responsibilities and service
    limits?

## Technology and vendors

-   Which transcription vendor, if any, meets the privacy and
    contractual requirements for the first market?
-   Is recording enabled at launch or deferred?
-   Which payment and payout methods are supported in country one?
-   Which calendar integrations are launch-critical?
-   Which SMS provider and country registrations are needed?
-   What data residency and backup locations are acceptable?

## Organisation and content

-   Is Covenant Ready included in the Impact church plan or sold
    separately?
-   Which church/organisation types are supported first?
-   Which guided healing programs launch first?
-   Who reviews and maintains program content?
-   What aggregate reporting thresholds are required?

------------------------------------------------------------------------

# 19. What the original plan forgot: priority checklist

The following are the most important omissions to close before treating
Phase 3 as implementation-ready.

### P0 --- Must be resolved before a real launch

-   [ ] Country-one market and regulatory scope.
-   [ ] Provider taxonomy and service-specific scope permissions.
-   [ ] Credential verification and expiry workflow.
-   [ ] Client location and cross-border eligibility checks.
-   [ ] Consent lifecycle, including AI, recording, referrals and
    organisation sponsorship.
-   [ ] Privacy/data inventory, retention, export and deletion.
-   [ ] Security threat model, audit and incident response.
-   [ ] Crisis response ownership and local escalation pathways.
-   [ ] Minor/vulnerable-person policy.
-   [ ] Payment ledger, refunds, chargebacks, payout reconciliation and
    tax treatment.
-   [ ] Provider and client complaint process.
-   [ ] Support/admin console with strict sensitive-data access.
-   [ ] Accessibility and language baseline.
-   [ ] Terms, privacy notices, provider agreement and client service
    disclosures.

### P1 --- Needed for a competitive operating system

-   [ ] Client portal and secure messaging.
-   [ ] Calendar integrations and time-zone correctness.
-   [ ] Invoices, statements and finance exports.
-   [ ] Client import/export and migration tools.
-   [ ] Reviews and reputation management.
-   [ ] Provider onboarding and activation journey.
-   [ ] Waitlists, attendance and cancellation workflows.
-   [ ] Team roles and access controls.
-   [ ] Referral handoff and tracking.
-   [ ] Organisation-funded care.
-   [ ] Product analytics and provider ROI reporting.
-   [ ] Support workflows and service reliability dashboards.

### P2 --- Differentiation and expansion

-   [ ] AI practice copilot and content studio.
-   [ ] Advanced funnels and marketing automation.
-   [ ] Workshops, cohorts and memberships.
-   [ ] Supervision marketplace and CPD.
-   [ ] Guided healing programs.
-   [ ] Peer-support training and marketplace.
-   [ ] Multi-country localisation and local payment methods.
-   [ ] Accounting, calendar and practice integrations.
-   [ ] White-label or branded provider websites, if validated by
    demand.

------------------------------------------------------------------------

# 20. Recommended MVP and launch strategy

Do not attempt to ship every suite as one release. The best first
commercial release is a complete, narrow Practice OS that solves a
frequent and expensive provider problem.

## MVP promise

**"Manage your clients, bookings, consent, notes, payments and
follow-ups in one place---and grow your practice from the same
platform."**

## MVP audience

Start with one clearly defined provider segment in one launch country. A
reasonable candidate is verified independent counsellors/coaches who
already sell sessions through MyVow, but the actual segment should be
selected using provider interviews and legal feasibility.

## MVP must include

1.  Provider plan and entitlement management.
2.  Provider onboarding and clear scope labels.
3.  Client CRM and enquiry pipeline.
4.  Booking and time-zone-safe scheduling.
5.  Intake, consent and service agreements.
6.  Secure notes with human signature.
7.  Client portal for appointments, forms and resources.
8.  Invoices, receipts, refunds and payout statements.
9.  Basic reminders and follow-up tasks.
10. Provider dashboard and basic revenue/conversion analytics.
11. Client support, complaint and incident reporting.
12. Data export and account closure workflow.

## Defer until the core workflow works

-   Session recording and transcription.
-   Advanced AI clinical workflows.
-   Public outcomes badges.
-   Complex quiz funnels.
-   Global telehealth availability.
-   Peer coach marketplace.
-   Multiple-country launch.
-   Broad claims of clinical effectiveness.

## Pilot design

-   Recruit a small cohort of providers across the selected segment.
-   Observe their current workflow before onboarding.
-   Help them import only the data they are authorised to move.
-   Track time to first booking, workflow completion and support burden.
-   Interview clients about booking, consent and portal usability.
-   Run privacy and safety tabletop exercises.
-   Review every complaint, failed payment and access-control issue.
-   Decide whether to expand based on evidence, not sign-up volume
    alone.

------------------------------------------------------------------------

# 21. Final strategic recommendation

MyVow's strongest opportunity is not to become another directory or
another generic therapist notes app. It is to connect **practice
operations, client acquisition, trusted provider supply and multiple
ethical revenue streams** in one marketplace.

The winning sequence is:

1.  Make the existing marketplace trustworthy and globally scoped one
    country at a time.
2.  Give providers a complete daily operating system.
3.  Prove that the tools save time and improve provider economics.
4.  Add growth tools that help providers earn from more than one-to-one
    sessions.
5.  Add team, church and organisation workflows.
6.  Expand healing programs and peer support only when governance and
    supervision are ready.

The flywheel remains:

**People find appropriate support → providers deliver good services →
clients return or refer appropriately → providers earn sustainably →
providers invest in their practice → more qualified providers join →
more people find suitable support.**

The Practice OS is the subscription anchor. The Growth Engine is the
revenue multiplier. Trust and Quality are the platform's licence to
operate. Churches and organisations add distribution and funded access.
Healing and Empowerment can expand reach and future supply, but must
never weaken professional boundaries.

**The measure of success is not how many tools MyVow ships. It is
whether qualified providers can build a more sustainable practice,
clients can access appropriate support safely, and the platform can
repeat that outcome across markets.**

------------------------------------------------------------------------

# Appendix A --- Suggested provider onboarding journey

1.  Create account and verify identity.
2.  Select provider category and service types.
3.  Select country/jurisdictions where services will be offered.
4.  Submit relevant credentials and evidence.
5.  Complete scope, safeguarding and code-of-conduct training.
6.  Complete profile and service disclosures.
7.  Configure availability, prices, policies and payout details.
8.  Preview public profile and booking journey.
9.  Receive approval or a clear request for additional information.
10. Complete first test booking and payout walkthrough.
11. Activate profile and receive a guided first-30-days plan.

# Appendix B --- Suggested client journey

1.  Search by need, service type, language, location and availability.
2.  Review provider credentials, scope, approach, price and policies.
3.  Select an appropriate service or request a referral.
4.  Complete booking and payment.
5.  Review service agreement, consent and privacy information.
6.  Complete only the necessary intake.
7.  Attend the session or program.
8.  Access agreed resources and follow-up tasks.
9.  Review next steps with the provider.
10. Continue, complete, pause or receive a referral.
11. Access receipts, records and privacy controls.

# Appendix C --- Required policy and operational documents

-   Provider terms and marketplace agreement.
-   Client terms of service.
-   Privacy notice and data processing disclosures.
-   Cookie and analytics notice.
-   Provider code of conduct.
-   Client code of conduct.
-   Credential verification policy.
-   Scope-of-practice policy.
-   Country launch and cross-border service policy.
-   Telehealth policy.
-   Consent and recording policy.
-   AI use and disclosure policy.
-   Data retention and deletion schedule.
-   Data subject request procedure.
-   Security incident and breach response plan.
-   Crisis and safeguarding escalation protocol.
-   Complaints, appeals and disciplinary policy.
-   Refund, cancellation and no-show policy.
-   Review and testimonial policy.
-   Referral and conflict-of-interest policy.
-   Group confidentiality agreement.
-   Minor and vulnerable-person safeguarding policy.
-   Organisation administrator and sponsored-care privacy policy.
-   Accessibility and language policy.
-   Business continuity and disaster recovery plan.

# Appendix D --- Questions for provider discovery interviews

-   What tools do you currently use to manage enquiries, bookings,
    notes, payments and follow-up?
-   Which task consumes the most unpaid administrative time?
-   Where do prospective clients abandon the booking process?
-   What makes a client a good fit or a poor fit for your service?
-   Which services generate the most sustainable income?
-   What do you wish you could sell but cannot currently deliver
    efficiently?
-   What information do you need before a first appointment?
-   What do clients repeatedly forget or struggle to complete?
-   Which integrations are essential?
-   What would make you trust MyVow with sensitive records?
-   What would make you refuse to use it?
-   Which subscription price feels justified by measurable value?
-   What would make you move your active practice workflow to MyVow?

# Appendix E --- Release readiness checklist

-   [ ] Country and provider scope approved.
-   [ ] Provider verification operational.
-   [ ] Client and provider terms published.
-   [ ] Consent and disclosure templates reviewed.
-   [ ] Privacy and security assessment completed.
-   [ ] Sensitive access audit tested.
-   [ ] Crisis and safeguarding process staffed and tested.
-   [ ] Payment, refund and payout reconciliation tested.
-   [ ] Data export and deletion tested.
-   [ ] Accessibility review completed.
-   [ ] Support team trained.
-   [ ] Provider onboarding and help content ready.
-   [ ] Monitoring, alerts and incident runbooks ready.
-   [ ] Feature flags and rollback tested.
-   [ ] Pilot success and stop criteria approved.
