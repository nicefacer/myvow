/**
 * Whether the student-facing K-12 service is available to license yet.
 *
 * The same shape, and the same reason, as `API_AVAILABLE` in
 * src/lib/pricing.ts: a published agreement must not grant a thing that does
 * not exist. A model built for K-12 students is planned -- it is why the
 * school paperwork was written at all -- and until it ships, the US K-12
 * Terms license staff use and gate student use behind this flag rather than
 * forbidding it in prose that would then have to be found and rewritten in
 * four documents.
 *
 * Flipping this to `true` is not a copy change. Before a student uses the
 * service, all of these have to be true, and the pages say so to the reader:
 *
 * - the student-facing model exists and has been evaluated for that audience;
 * - the safety layer has age-appropriate thresholds and an escalation route
 *   that reaches the school rather than a marriage counsellor;
 * - a signed student-data rider is in place with the Customer, carrying the
 *   state-law terms (SOPIPA, NY Ed Law 2-d, Illinois SOPPA and the rest);
 * - verifiable parental consent is collected where COPPA or state law needs
 *   it, and Schedule 1 of the K-12 DPA has been amended to describe the
 *   processing;
 * - accounts for under-18s are separated from the adult product rather than
 *   being the same account with a different age on it.
 *
 * So the flag is the single gate: while it is false the agreements say the
 * student service is in development and license staff only, and the sentence
 * that grants it cannot be reached from anywhere.
 */
export const K12_STUDENT_SERVICE_AVAILABLE = false

/**
 * How the planned student service is described to a reader while it is
 * unavailable. One phrase, used by every page that mentions it, so the
 * roadmap cannot be stated three different ways.
 */
export const K12_STUDENT_SERVICE_STATUS = 'in development and not yet available to license'
