/**
 * What analytics is allowed to read.
 *
 * MyVow analyses its own platform data for research and product insight. "It
 * is our own data" is not a HIPAA exception: internal research on protected
 * health information still requires de-identification, an IRB waiver, or
 * patient authorization. De-identification is the only one of those a codebase
 * can enforce, so this file enforces it.
 *
 * The approach is HIPAA Safe Harbor, §164.514(b)(2): remove all eighteen
 * listed identifiers and the data stops being PHI. Safe Harbor is mechanical
 * rather than a judgement call, which is precisely why it can be a test.
 *
 * The allowlist is PER COLUMN, not per model. A column added to a readable
 * model tomorrow is excluded by default, because the realistic way this
 * boundary breaks is not somebody deliberately querying a transcript -- it is
 * a new column nobody thought about.
 */

/**
 * Column-name shapes that mark a column as carrying an identifier or free
 * text. A test asserts nothing in the allowlist matches any of these.
 *
 * This is the check that catches a careless future addition. It is a name
 * heuristic and therefore imperfect, which is why it complements the explicit
 * allowlist rather than replacing it.
 */
export const PHI_NAME_PATTERNS: readonly RegExp[] = [
  /encrypted/i,
  /transcript/i,
  /^content$/i,
  /^body$/i,
  /notes?$/i,
  /email/i,
  /phone/i,
  /firstName/i,
  /lastName/i,
  /^name$/i,
  /address/i,
  /ipAddress/i,
  /userAgent/i,
  /token/i,
  /^subjectId$/i,
  /statement/i,
  /reply/i,
  /^title$/i,
  /preacher/i,
]

/**
 * Model to the columns analytics may read.
 *
 * Everything here is a count, a timestamp, an enum, a boolean, or integer
 * money. No free text, no names, no identifiers.
 *
 * Timestamps are readable because analytics truncates them to a month before
 * emitting anything. Safe Harbor permits year only for dates; month is
 * stricter than the rule requires and avoids the argument.
 *
 * Foreign keys such as counselorId and churchId are readable as GROUPING keys
 * only. They are never emitted -- suppression and the named queries enforce
 * that, and a test asserts subjectId in particular never appears.
 */
export const READABLE_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  EscrowTransaction: [
    'id',
    'counselorId',
    'status',
    'sourceCurrency',
    'grossAmountSourceCents',
    'discountCents',
    'platformFeeBps',
    'platformTakeCents',
    'counselorPayoutCents',
    // The processor's actual fee and who bore it: integer money, so the
    // platform can see what processing cost it. processorFeeRef is a gateway
    // identifier and deliberately not listed.
    'processorFeeCents',
    'counselorProcessorFeeCents',
    'counselorTransferCents',
    'refundedCents',
    'counselorCompletedAt',
    'clientCompletedAt',
    'releasedAt',
    'refundedAt',
    'createdAt',
  ],
  DisputeClaim: [
    'id',
    'escrowId',
    'claimType',
    'requestedRefundBps',
    'status',
    'resolutionRefundBps',
    'resolvedAt',
    'rematchOffered',
    'createdAt',
  ],
  CourseEnrollment: [
    'id',
    'courseId',
    'tier',
    'seatCount',
    'paidCents',
    'currency',
    'status',
    'completedAt',
    'createdAt',
  ],
  // Counts of which rule fired, never the text that tripped it.
  FirewallEvent: ['id', 'verdictKind', 'ruleId', 'route', 'createdAt'],
  CovenantSubscription: ['id', 'tier', 'planType', 'status', 'messageCount', 'createdAt'],
  ChurchMembership: ['id', 'churchId', 'role', 'status', 'invitedAt', 'acceptedAt'],
  // Session shape and lifecycle. Never its messages.
  CounselingSession: [
    'id',
    'counselorId',
    'providerTypeAtMatch',
    'status',
    'openedAt',
    'closedAt',
    'createdAt',
  ],
  Counselor: [
    'id',
    'providerType',
    'isApproved',
    'approvedAt',
    'payoutsEnabled',
    'hourlyRateCents',
    'createdAt',
  ],
  Church: ['id', 'country', 'isActive', 'createdAt'],
  // Sermon and SermonChunk are deliberately absent, including their harmless
  // metadata.
  //
  // The promise made to churches is that their material is never pooled with
  // another congregation's. Counting sermons across churches would not expose
  // any content, but it is still an aggregate built from every church's
  // library, and a promise with a quiet exception in it is not the promise
  // that was made. If a platform-level sermon metric is ever genuinely needed,
  // it should be a deliberate decision with the churches told, not a column
  // that slipped onto an allowlist.
}

export function isReadable(model: string, column: string): boolean {
  return READABLE_COLUMNS[model]?.includes(column) ?? false
}

/**
 * Throws unless the column is allowlisted.
 *
 * Names both parts, because the useful information when this fires is exactly
 * which column somebody reached for.
 */
export function assertReadable(model: string, column: string): void {
  if (!isReadable(model, column)) {
    throw new Error(
      `Analytics may not read ${model}.${column}. If this is genuinely non-identifying, add it to READABLE_COLUMNS; if it is not, the answer is an IRB waiver rather than a code change.`
    )
  }
}
