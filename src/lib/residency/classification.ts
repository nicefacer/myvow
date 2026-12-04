/**
 * Which models hold a data subject's personal data.
 *
 * REGIONAL rows move with the person they describe. GLOBAL rows are identical
 * in every deployment.
 *
 * A test parses schema.prisma and fails if any model is missing here, or if
 * any entry here no longer exists. That is the point of the file: adding a
 * model without deciding what it holds becomes a build failure rather than
 * something discovered halfway through a migration.
 *
 * It is also, incidentally, the inventory a data protection regulator asks
 * for first.
 *
 * The rule when classifying: does a row name, describe, or belong to an
 * identifiable person? If yes it is REGIONAL. Where the answer is arguable,
 * REGIONAL is the safe side -- moving a row that did not need to move costs
 * nothing, leaving one behind is the failure that matters.
 */

export type DataClass = 'REGIONAL' | 'GLOBAL'

export const MODEL_CLASSIFICATION: Readonly<Record<string, DataClass>> = {
  // --- Identity and authentication --------------------------------------
  User: 'REGIONAL',
  UserPhi: 'REGIONAL',
  Account: 'REGIONAL',
  Session: 'REGIONAL',
  VerificationToken: 'REGIONAL',
  // Both describe one person's access to their own account, so they move with
  // that person exactly as the rest of their credentials do.
  AuthCode: 'REGIONAL',
  TrustedDevice: 'REGIONAL',
  // A second user table from the coach-side application. Still people.
  CoachUser: 'REGIONAL',
  // Key and expiry only. Nothing in a row identifies anybody.
  CapKey: 'GLOBAL',

  // --- Counselors and clinical ------------------------------------------
  // A counselor is a data subject in their own right, in their own country.
  Counselor: 'REGIONAL',
  ClinicalExtension: 'REGIONAL',
  PastoralExtension: 'REGIONAL',
  CounselingSession: 'REGIONAL',
  CounselingMessage: 'REGIONAL',
  SessionFeedback: 'REGIONAL',
  CaseNote: 'REGIONAL',
  EngagementConsent: 'REGIONAL',
  ServiceScopeAgreement: 'REGIONAL',
  ServiceQuote: 'REGIONAL',
  CovenantCaseProfile: 'REGIONAL',
  HumanReview: 'REGIONAL',
  SafetyEvent: 'REGIONAL',
  CrisisEvent: 'REGIONAL',
  // Carries subjectId: which person tripped which rule.
  FirewallEvent: 'REGIONAL',

  // --- Coach marketplace listings ---------------------------------------
  // A public profile is still a named person's data.
  CoachProfile: 'REGIONAL',
  // A listing belongs to one counselor and moves with them.
  CoachService: 'REGIONAL',
  // Testimonials name real couples.
  CoachTestimonial: 'REGIONAL',
  // My Services storefront products belong to one coach and move with them.
  CoachProduct: 'REGIONAL',
  CoachProductPackage: 'REGIONAL',
  CoachProductBenefit: 'REGIONAL',
  CoachProductExtra: 'REGIONAL',
  CoachProductFaq: 'REGIONAL',
  CoachProductMedia: 'REGIONAL',
  // A review names its author.
  CoachProductReview: 'REGIONAL',
  // My Forum: a coach's community and its members/posts are people's data.
  CoachForum: 'REGIONAL',
  CoachForumCategory: 'REGIONAL',
  CoachForumMember: 'REGIONAL',
  CoachForumPost: 'REGIONAL',
  CoachForumComment: 'REGIONAL',
  CoachForumPostLike: 'REGIONAL',
  // My Trainings: a coach's self-reported certifications and awards.
  CoachCredential: 'REGIONAL',
  // A coach's own page arrangement: her layout choices and headings, which
  // describe her listing rather than any client.
  CoachStorefrontSection: 'REGIONAL',
  // Anonymous counts with no viewer identity, but each row belongs to one
  // coach's storefront, so it moves with her.
  CoachStorefrontEvent: 'REGIONAL',
  // Slice 23: the shop admin fee schedule. A rate, not a person: identical
  // in every deployment, like PlatformFeeSetting.
  ShopFeeSetting: 'GLOBAL',
  // A seller's earnings and withdrawals. Names the seller.
  ShopSellerLedgerEntry: 'REGIONAL',
  // A seller's payout account link and withdrawals. Name the seller.
  ShopPayoutAccount: 'REGIONAL',
  ShopPayout: 'REGIONAL',
  CoachApplication: 'REGIONAL',
  CoachSubscription: 'REGIONAL',
  // Slice 20a coach schedule: availability, time off, appointments (client link).
  CoachAvailability: 'REGIONAL',
  CoachTimeOff: 'REGIONAL',
  CoachAppointment: 'REGIONAL',
  BookingRequest: 'REGIONAL',
  ReferralLink: 'REGIONAL',

  // --- AI and self-guided work ------------------------------------------
  AiConversation: 'REGIONAL',
  AiChatMessage: 'REGIONAL',
  AiMilestone: 'REGIONAL',
  // The ChatRestore workspace. All four belong to one identifiable person and
  // move with them. The folder and the switch hold no counseling material
  // themselves, but the rule here is whether a row BELONGS to a data subject,
  // not whether it is sensitive -- a list of the projects somebody opened
  // describes what they are working through, and a connector row says what
  // they let the model reach.
  ChatRestoreProject: 'REGIONAL',
  ChatRestoreCollection: 'REGIONAL',
  // Its sealed body is lifted straight out of a counseling conversation, so
  // this is REGIONAL for the same reason AiChatMessage is.
  ChatRestoreCollectionItem: 'REGIONAL',
  ChatRestoreConnector: 'REGIONAL',
  // What a member agreed to in conversation, sealed from the same material as
  // AiChatMessage, so it moves with them for the same reason.
  ConversationAgreement: 'REGIONAL',
  ChatFeedback: 'REGIONAL',
  JournalEntry: 'REGIONAL',
  WeeklyCheckIn: 'REGIONAL',
  MoodLog: 'REGIONAL',
  PrayerLog: 'REGIONAL',
  MarriageEvent: 'REGIONAL',
  RestorationPlan: 'REGIONAL',
  PlanDay: 'REGIONAL',
  Streak: 'REGIONAL',
  XPEvent: 'REGIONAL',
  // The catalogue of badges that can be earned.
  Badge: 'GLOBAL',
  // Who earned one.
  UserBadge: 'REGIONAL',

  // --- Courses and certificates -----------------------------------------
  // Curriculum reads the same in every country.
  Course: 'GLOBAL',
  CourseModule: 'GLOBAL',
  CourseQuestion: 'GLOBAL',
  // Someone's participation and their written answers about their marriage.
  CourseEnrollment: 'REGIONAL',
  CourseProgress: 'REGIONAL',
  CourseAnswer: 'REGIONAL',
  CertificateReview: 'REGIONAL',
  Certificate: 'REGIONAL',
  CertificateDelivery: 'REGIONAL',
  CounselorTrainingRecord: 'REGIONAL',
  TrainingSubscription: 'REGIONAL',
  DisclosureDocument: 'GLOBAL',
  // Names the person who signed and is legal evidence about them, the same way
  // SermonAttestation is: signerName, signerTitle and signerEmail, plus
  // ipAddress and userAgent, which are personal data in their own right. Being
  // a business contact rather than a member does not make a named natural
  // person somebody else's data subject, and a counselor-signed agreement is
  // evidence about a counselor, who is REGIONAL. Left GLOBAL, this table would
  // be missing from the inventory a regulator reads to answer an EU signer's
  // access or erasure request.
  BusinessAssociateAgreement: 'REGIONAL',
  KnowledgeBaseArticle: 'GLOBAL',
  // Public-domain Bible text. No data subject anywhere in the table, and the
  // rows are byte-identical in every region by design -- the guardrail's whole
  // guarantee is that a quoted verse matches this corpus exactly, so a
  // per-region copy would be a way for them to diverge.
  ScriptureVerse: 'GLOBAL',
  // The catalogue of Bible editions, and which may be quoted. GLOBAL for the
  // same reason ScriptureVerse is, and more strongly: scripture_verses carries
  // a foreign key to this table, so a per-region copy would let an edition
  // exist in one region and not another, and the verses keyed to it would
  // become unreadable the moment a member's data moved.
  //
  // It is the one GLOBAL row here that names people -- submittedByUserId and
  // reviewedByUserId. They are staff acting in an administrative capacity on a
  // published text, recorded for provenance, and the rule's question is
  // whether the row is ABOUT an identifiable person: this one is about an
  // edition of the Bible. Were that ever to change -- a contributor portal
  // where congregations submit their own texts, say -- the ids belong in a
  // REGIONAL submission table pointing here, not in this row.
  ScriptureTranslation: 'GLOBAL',

  // --- Knowledge ownership -----------------------------------------------
  // An organisation, not a person -- the same reasoning as Church.
  Institution: 'GLOBAL',
  // Links a named person to an institution. A roster entry about an
  // identifiable person, so it moves with them, exactly as ChurchMembership
  // does.
  InstitutionMembership: 'REGIONAL',
  // Who a knowledge library belongs to. Two of the three kinds name an
  // organisation, but an INDIVIDUAL owner names a person and carries their
  // name in displayName. The rule when classifying is that an arguable row is
  // REGIONAL, and here it is not even arguable for a third of the rows, so the
  // model is REGIONAL: moving a church's owner row that did not need to move
  // costs nothing, leaving an individual's behind is the failure that matters.
  KnowledgeOwner: 'REGIONAL',
  // A library's canon, edition and emphasis. The canon and edition are
  // configuration, but `guidance` is prose an administrator wrote and
  // `updatedByUserId` names them, and an INDIVIDUAL owner's profile describes
  // one person's own library. REGIONAL is the arguable-case answer the rule
  // asks for, and the cost of moving a church's row that need not move is
  // nothing.
  OwnerTraditionProfile: 'REGIONAL',

  // --- Church ------------------------------------------------------------
  // An organisation, not a person.
  Church: 'GLOBAL',
  // Links a named person to an affiliation inside their own congregation.
  ChurchMembership: 'REGIONAL',
  // A pseudonym, but one the User table resolves, beside the church the person
  // belongs to -- a row about an identifiable person, the same reasoning as
  // CaseAccessEvent. It moves with the member.
  ChurchMemberProxy: 'REGIONAL',
  // Per-church daily counts, no subject column. Arguable, so REGIONAL per the
  // rule above: the counts are stored before small-cell suppression is
  // applied (suppression happens when they are shown), so in a small
  // congregation "one escalation to a human today" describes an identifiable
  // person. And like Sermon, it is a congregation's own data and moves with
  // the congregation.
  ChurchDashboardMetric: 'REGIONAL',
  // A named church leader's name and email, sent from the public /church
  // page. A row about an identifiable person, so it moves with them.
  ChurchBriefingRequest: 'REGIONAL',
  // A visitor's name, email and free text from the public /contact form. The
  // subject list includes "Counseling request" and "Prayer request", so the
  // message body can carry whatever someone chose to tell us about their
  // marriage -- personal data about an identifiable person, and sensitive
  // besides. It moves with them.
  ContactMessage: 'REGIONAL',
  // A church's SCIM provisioning credential. Only a hash is stored, but it is a
  // church-scoped secret that provisions that congregation's roster, so it
  // moves with the church, the same as the roster it acts on.
  ScimToken: 'REGIONAL',
  // A saved ChatRestore prompt. A CHURCH-scoped one is a congregation's own
  // content and moves with it; a PRIVATE one is its author's. REGIONAL either way.
  SavedPrompt: 'REGIONAL',
  // A church's doctrinal emphasis text. Org content, but updatedByUserId names
  // an admin, so REGIONAL on the safe side.
  ChurchDoctrinalProfile: 'REGIONAL',
  // A church's own crisis contact (its care line), shown to its members. Org
  // config, no member data; REGIONAL on the safe side as church-scoped content.
  ChurchCrisisContact: 'REGIONAL',

  // --- Case handoff ------------------------------------------------------
  // A proposed transfer of a client's case between counselors. About a client
  // and two counselors, all data subjects.
  CaseHandoff: 'REGIONAL',

  // --- Money -------------------------------------------------------------
  EscrowTransaction: 'REGIONAL',
  EscrowAuditTrail: 'REGIONAL',
  DisputeClaim: 'REGIONAL',
  DisputeTriage: 'REGIONAL',
  // What the two parties said to each other about the work, encrypted. Names
  // its author and describes the counseling.
  DisputeMessage: 'REGIONAL',
  // A refund owed to a named buyer and borne by a named seller, with the
  // figure they agreed. Two people per row.
  RefundRequest: 'REGIONAL',
  // A buyer asking a named seller for more work, in their own (encrypted)
  // words. Two people per row again.
  AddOnRequest: 'REGIONAL',
  // Conduct: a report names the person reported and the person reporting, and
  // an action names whose account it was taken against. People, both.
  ConductReport: 'REGIONAL',
  ConductAction: 'REGIONAL',
  PlatformGoodwillPayment: 'REGIONAL',
  PackagePurchase: 'REGIONAL',
  RetainerSubscription: 'REGIONAL',
  CovenantSubscription: 'REGIONAL',
  CovenantPayment: 'REGIONAL',
  LedgerTransaction: 'REGIONAL',
  Wallet: 'REGIONAL',
  Order: 'REGIONAL',
  OrderItem: 'REGIONAL',
  // A promotion. Its redemptions are the personal part.
  DiscountCode: 'GLOBAL',
  DiscountRedemption: 'REGIONAL',
  // Platform configuration, identical everywhere.
  PlatformFeeSetting: 'GLOBAL',
  // The company's own books: expected monthly spend and the bank balance on a
  // date. Nobody's personal data -- the staff id on each row is who keyed it
  // in, the same audit metadata PlatformFeeSetting carries -- so one copy
  // serves every region.
  FinanceInputSet: 'GLOBAL',
  CashPositionSnapshot: 'GLOBAL',
  BoostPricing: 'GLOBAL',
  // Roadmap and milestones access. Arguable, so REGIONAL per the rule above: `label` is free
  // text an admin writes to identify the recipient and will in practice hold
  // people's names, `issuedByUserId` names the admin who granted it, and
  // lastViewedAt/viewCount describe an identifiable person's behaviour.
  ContentAccessGrant: 'REGIONAL',
  // Shop catalogue.
  Product: 'GLOBAL',
  // Product reviews carry an author name and email.
  Review: 'REGIONAL',

  // --- Messaging and community -------------------------------------------
  Conversation: 'REGIONAL',
  ConversationParticipant: 'REGIONAL',
  // When an identifiable person was last active. Behavioural data about a
  // named user, so it follows Conversation rather than the config tables.
  UserPresence: 'REGIONAL',
  Message: 'REGIONAL',
  Notification: 'REGIONAL',
  // A room is a container; its posts are what people wrote.
  CommunityGroup: 'GLOBAL',
  CommunityPost: 'REGIONAL',
  CovenantCommunityRoom: 'GLOBAL',
  CovenantCommunityPost: 'REGIONAL',
  CovenantCommunityComment: 'REGIONAL',
  // Slice 13 community forum v2: media attachments and bans both name/target
  // an identifiable person (uploader, banned member), same as the posts they
  // extend.
  CovenantCommunityPostMedia: 'REGIONAL',
  CovenantCommunityRoomBan: 'REGIONAL',

  // --- Published content --------------------------------------------------
  // Published marketing copy, deliberately the same in every deployment. The
  // author link is a byline, not a record about the author.
  BlogPost: 'GLOBAL',
  // Comments carry a commenter's name and email.
  Comment: 'REGIONAL',
  // Uploads can contain anything, including a photograph of somebody.
  Media: 'REGIONAL',
  // Slice 9: same reasoning as Media -- an uploaded file can show anybody.
  MediaObject: 'REGIONAL',
  // Slice 9 coach-authored courses. Published curriculum like BlogPost, but a
  // draft is a coach's unpublished work tied to their account, and lesson
  // bodies can quote a coach's own client stories. Arguable, so REGIONAL.
  CoachCourse: 'REGIONAL',
  CoachCourseSection: 'REGIONAL',
  CoachCourseLesson: 'REGIONAL',
  CoachCourseActivity: 'REGIONAL',
  // Slice 10: which coach asked the AI for what, and when. A person's activity.
  CoachCourseAiJob: 'REGIONAL',
  // Slice 11. A release is published curriculum, but it embeds the author's
  // course; kept with the course, like the course itself.
  CoachCourseRelease: 'REGIONAL',
  // Who studies what, their progress, what they wrote, what they paid.
  CoachCourseEnrollment: 'REGIONAL',
  CoachCourseProgress: 'REGIONAL',
  CoachCourseResponse: 'REGIONAL',
  CoachCourseSale: 'REGIONAL',
  // Slice 22c: a buyer's purchase of a coach product. Names the buyer.
  CoachProductOrder: 'REGIONAL',

  // --- Ministry operations -------------------------------------------------
  // Mostly organisational, but Slice 2 (commerce-content) added
  // submittedByUserId for member-submitted "promote my event" listings --
  // arguable, so REGIONAL per the rule above, the same call already made for
  // ChurchBriefingRequest and ContactMessage.
  Event: 'REGIONAL',
  EventRegistration: 'REGIONAL',
  EventVolunteer: 'REGIONAL',
  // A programme and its activities describe work, not people.
  Program: 'GLOBAL',
  ProgramActivity: 'GLOBAL',
  // Reports carry a named author.
  ProgramReport: 'REGIONAL',
  // People a ministry serves, with intake and needs assessments.
  Beneficiary: 'REGIONAL',
  BeneficiaryService: 'REGIONAL',
  Volunteer: 'REGIONAL',
  // A member's own "promote my event/program" inquiry.
  PromotionRequest: 'REGIONAL',
  // A member-submitted public listing; submittedByUserId names them.
  ProgramListing: 'REGIONAL',
  // Slice 25c: an admin-set price per listing type. Names no one but the
  // admin who last changed it, and that is an id, not a person's details.
  ListingFee: 'GLOBAL',
  // A timestamp of one member's chat turn -- describes their usage pattern.
  ChatUsageEvent: 'REGIONAL',

  // --- Slice 4: community engagement, Groups, Prayer Circles ------------
  // Each names the member who liked/followed a post.
  CommunityPostLike: 'REGIONAL',
  CommunityPostFollow: 'REGIONAL',
  // createdByUserId names the founder; member-run and member-populated.
  Group: 'REGIONAL',
  GroupMembership: 'REGIONAL',
  GroupPost: 'REGIONAL',
  GroupComment: 'REGIONAL',
  // Slice 15a: applicantUserId/reviewedByUserId name the applicant/admin.
  GroupApplication: 'REGIONAL',
  // leaderUserId names the leader; staff-curated but still about a person.
  PrayerCircle: 'REGIONAL',
  PrayerCircleMembership: 'REGIONAL',
  PrayerCirclePost: 'REGIONAL',
  PrayerCircleSession: 'REGIONAL',
  TestimonialLiveSession: 'REGIONAL',
  TestimonialSessionInvite: 'REGIONAL',

  // --- Slice 5: friends, referral attribution, social graph --------------
  // Names both the referrer and the referred member.
  ReferralAttribution: 'REGIONAL',
  // Names the referrer the milestone reward was granted to.
  AffiliateReward: 'REGIONAL',
  // A follow relationship between two named people.
  Follow: 'REGIONAL',
  // Per-person notification channel preferences and registered push endpoints.
  NotificationPreference: 'REGIONAL',
  PushSubscription: 'REGIONAL',
  // Slice 15b: a block relationship between two named people.
  Block: 'REGIONAL',
  FriendPost: 'REGIONAL',
  FriendPostLike: 'REGIONAL',
  FriendPostComment: 'REGIONAL',
  FriendPostTag: 'REGIONAL',

  // --- Employment ----------------------------------------------------------
  // Employees are data subjects, and these are among the most sensitive rows
  // in the schema: salary, bank details, tax information, appraisals.
  Staff: 'REGIONAL',
  Attendance: 'REGIONAL',
  PayrollRecord: 'REGIONAL',
  PerformanceReview: 'REGIONAL',

  // --- Sermons -------------------------------------------------------------
  // Church content, but a transcript names congregants and describes their
  // circumstances -- a pastor illustrating with "a couple in this church came
  // to me last month" is personal data about identifiable people. It moves
  // with the congregation it belongs to.
  // Was Sermon and SermonChunk until the library stopped holding only
  // sermons; the classification is unchanged, because what the rows describe
  // is unchanged.
  KnowledgeDocument: 'REGIONAL',
  DocumentChunk: 'REGIONAL',
  // Names the person who granted the rights and is legal evidence about
  // them. Was SermonAttestation; the classification is unchanged, because
  // what the row describes is unchanged.
  DocumentRightsGrant: 'REGIONAL',
  // A member's own consent, keyed on their subject token: evidence about one
  // person, which moves with them.
  EvalConsent: 'REGIONAL',
  // A member's own words, kept with their consent to evaluate retrieval. Among
  // the most personal rows in this schema: a question typed to a marriage
  // counselling assistant. Not arguable.
  EvalQuestion: 'REGIONAL',
  // A verdict on whether a passage answers one of those questions. It hangs
  // off a REGIONAL question, cascades with it, and names the staff member who
  // judged. Leaving it behind would leave a fragment of a member's
  // conversation in a region their data had left.
  EvalJudgement: 'REGIONAL',
  // Points at one church's sermon and nothing else.
  SermonJob: 'REGIONAL',
  // A caller name and a random nonce. Names, describes and belongs to nobody.
  WebhookNonce: 'GLOBAL',

  // --- Operations ----------------------------------------------------------
  // Records actions taken by identifiable people.
  AuditLog: 'REGIONAL',
  // Names the staff member who ran the query. The results it describes are
  // de-identified; the record of who asked is not.
  AnalyticsRun: 'REGIONAL',
  // Two identifiable people per row, which by the rule above settles it twice
  // over: staffUserId is the staff member who looked, and subjectId is the
  // member whose name they were given -- a pseudonym, but one the User table
  // resolves, so the row describes a real person's case being read. `reason`
  // is free text a reviewer writes about that person's circumstances, and
  // ipAddress is personal data about the reviewer in its own right. Left
  // GLOBAL, an EU member's access request could not be answered with the one
  // record that says who read their identity.
  CaseAccessEvent: 'REGIONAL',
  // The same two identifiable people per row as CaseAccessEvent -- staffUserId
  // who looked, and subjectId whose identity they were given -- from a general
  // admin surface rather than a clinical case. `reason` is free text about that
  // person, and ipAddress is personal data about the staff member. It moves
  // with the member, so REGIONAL for the same reasons.
  IdentityAccessEvent: 'REGIONAL',
  // Carries the member's subjectId beside a named staff account and the
  // reviewer whose claim was released: a row about two identifiable people,
  // the same reasoning as CaseAccessEvent. It moves with the member.
  ReviewClaimEvent: 'REGIONAL',
  // A grant names the person who holds an admin page and the administrator who
  // gave it; the event row names the same two people and says whether access
  // was given or taken away. Both describe identifiable people's access to
  // staff surfaces, so both move with the holder.
  AdminPageGrant: 'REGIONAL',
  AdminPageGrantEvent: 'REGIONAL',
  // A couple's milestones, keyed on their pseudonymous subject token.
  MarriageMilestone: 'REGIONAL',

  // --- Slice 1 foundation: support + testimonials -------------------------
  // A member's own support request and its thread; the reply author is a
  // named staff member or the member themself.
  SupportTicket: 'REGIONAL',
  SupportMessage: 'REGIONAL',
  // A member's personal testimony, plus their chosen byline.
  Testimonial: 'REGIONAL',

  // --- Theological Source Comparison Engine --------------------------------
  // A tradition is a label: "Churches of Christ", "Reformed Baptist". Reference
  // data, identical in every deployment, naming and describing nobody.
  TheologicalTradition: 'GLOBAL',
  // An institution rather than a person -- but the row records which named
  // staff member added it, which is one person's activity. REGIONAL on the
  // rule this file states: where the answer is arguable, REGIONAL is the safe
  // side.
  SourceOrganisation: 'REGIONAL',
  // Names an author and carries who attested the rights, and in the
  // sermon-backed case belongs to one congregation. Same reasoning as Sermon.
  TheologicalSource: 'REGIONAL',
  // An author's own words, chunked. Moves with the author's work.
  SourcePassage: 'REGIONAL',
  // A research subject plus the curator who wrote it. The subject itself names
  // nobody; the curator does.
  TheologicalQuestion: 'REGIONAL',
  // The position names no person -- its holders are separate rows -- but it is
  // curated content hanging off a question that moves, and splitting a question
  // from its positions across regions would leave a brief with no views in it.
  TheologicalPosition: 'REGIONAL',
  // Exists precisely to name a preacher or author and say what they hold.
  PositionHolder: 'REGIONAL',
  // A named person's argument, attributed to them.
  PositionEvidence: 'REGIONAL',
  // Carries a subjectId: which person researched which subject, and under
  // whose tenancy. The query itself is only ever stored as a hash, but the
  // subject token still makes the row about somebody.
  ComparisonBriefRun: 'REGIONAL',

  // --- Knowledge acquisition network ---------------------------------------
  // The tenant itself: a fellowship's name, slug and summary. Describes a
  // tradition, not a person.
  Denomination: 'GLOBAL',
  // An institution or an individual. PREACHER and PERSONAL_ARCHIVE
  // contributors are plainly people, the row carries a contact email address
  // and the name of whoever registered, and a congregation's archive is run by
  // identifiable people in a particular country. REGIONAL, and the arguable
  // cases go the safe way.
  KnowledgeContributor: 'REGIONAL',
  // A named person's role on an archive's roster.
  ContributorMembership: 'REGIONAL',
  // A person whose work is in the corpus, often with their dates. Many are
  // dead and some have been for a century, which does not make the row less
  // about an identifiable person.
  KnowledgeAuthor: 'REGIONAL',
  // Which named person preached which item. A claim about a person's work.
  ResourceAuthorship: 'REGIONAL',
  // Subject headings for one fellowship's library. Describes subjects.
  KnowledgeCategory: 'GLOBAL',
  // Which heading is on which item. Carries the user id of whoever filed it,
  // so it describes a staff member's or a contributor's act.
  ResourceCategoryLink: 'REGIONAL',
  // Contributed material. The same reasoning as Sermon: a sermon transcript
  // names congregants and describes their circumstances, and a personal
  // archive's material does so more often, not less.
  KnowledgeResource: 'REGIONAL',
  ResourceChunk: 'REGIONAL',
  // Names the person who granted permission, by name and office, with their
  // IP address and user agent. It is legal evidence about an identifiable
  // person, exactly as SermonAttestation is.
  ResourcePermissionGrant: 'REGIONAL',
  // Points at one contributor's resource and nothing else.
  ResourceJob: 'REGIONAL',
  // Who moved an item and what they wrote to the contributor about it.
  ResourceProcessingEvent: 'REGIONAL',
  // Deliberately holds NO identity of a reader -- that is the whole design --
  // but it does carry a credit line that normally names the author, and it is
  // a record of one contributor's material being used. It moves with the
  // contributor it belongs to.
  ResourceAttributionEvent: 'REGIONAL',
  // A named person asking for their material to be corrected or withdrawn,
  // in their own words.
  ResourceRequest: 'REGIONAL',
  // An institution on an outreach list, with a contact person's name, role and
  // work email address once staff add one, and free-text notes written about
  // them. Personal data about identifiable people, whatever the row's subject
  // is called.
  AcquisitionProspect: 'REGIONAL',
  // One member's own configuration of which libraries their assistant may
  // draw on. Keyed on their pseudonymous subject token, and it belongs to
  // them, so it moves with them exactly as their conversations do.
  MemberCorpusPreference: 'REGIONAL',
}

export function classifyModel(model: string): DataClass {
  const found = MODEL_CLASSIFICATION[model]
  if (!found) {
    throw new Error(
      `${model} is not classified. Decide whether it holds a data subject's personal data and add it to MODEL_CLASSIFICATION.`
    )
  }
  return found
}

/** Everything that would have to move with a person. */
export function regionalModels(): string[] {
  return Object.entries(MODEL_CLASSIFICATION)
    .filter(([, cls]) => cls === 'REGIONAL')
    .map(([model]) => model)
    .sort()
}
