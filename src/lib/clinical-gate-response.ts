import { NextResponse } from 'next/server'
import { BaaRequiredError, NppRequiredError } from '@/lib/consent'
import { recordFirewallEvent } from '@/lib/firewall-events'

/**
 * Turns a clinical gate refusal into the reply every gated route gives.
 *
 * Five routes now sit behind requireClinicalGates -- the consent route plus
 * booking, packages, quote acceptance and retainers -- and a member who is
 * stopped must be stopped the same way whichever one they hit. A client reads
 * `code` to decide whether to send them to the notice or nowhere at all, so a
 * route that spelled its refusal differently would be handled by nothing. One
 * function rather than five copies of the mapping.
 *
 * Returns null for anything that is not a gate refusal, so the caller keeps
 * its own error handling: a database outage is not a refusal and must not be
 * dressed as one.
 *
 * Separate module rather than consent.ts because consent.ts is imported by
 * scripts and by other library code that has no business pulling in
 * next/server -- and because consent.ts is where the errors are thrown, so
 * importing this from there would close a cycle.
 */
export function clinicalGateRefusal(
  err: unknown,
  context: { subjectId: string; route: string }
): NextResponse | null {
  // Not a failure: the member has a page to read first. It carries its own
  // code so the client can send them there instead of showing them the
  // generic "something went wrong", which would be both untrue and alarming.
  if (err instanceof NppRequiredError) {
    // Counted for the same reason the BAA refusal below is: a gate that
    // refuses everybody looks exactly like a gate that refuses the right
    // people, one member at a time. @@index([verdictKind, createdAt]) makes
    // "how many of these an hour" a query rather than a log trawl.
    recordFirewallEvent({
      subjectId: context.subjectId,
      verdictKind: 'NPP_REQUIRED',
      ruleId: 'clinical-npp-gate',
      route: context.route,
    })
    return NextResponse.json(
      {
        code: 'NPP_REQUIRED',
        error:
          'Before your first session with a licensed therapist, please read how your health information is handled.',
      },
      { status: 403 }
    )
  }

  // Also not a failure, and pointedly not the member's. Its own code because
  // the client must tell it apart from NPP_REQUIRED: that one sends the member
  // to a page to read, and this one must send them nowhere at all. Showing
  // someone a document to sign because their therapist has paperwork
  // outstanding would tell them they are the problem.
  //
  // The counselor's id rides on the error for us -- logged below, so an
  // operator can chase the signature -- and never crosses the wire. Who is out
  // of compliance is neither the member's to know nor anything they can act
  // on.
  if (err instanceof BaaRequiredError) {
    console.error('[consent] refused a clinical match: no live BAA', {
      counselorId: err.counselorId,
      route: context.route,
    })
    // hasLiveBaa answers false when no agreement is seeded at all, so an
    // environment that never ran `npm run disclosures:seed`, or one where the
    // row was retired, refuses every clinical match -- and the wording is
    // per-therapist, so nobody reports it as systemic. This row is what turns
    // "one therapist has paperwork outstanding" and "the ledger is empty" into
    // two different numbers.
    //
    // Deliberately no counselor id, here or in ruleId. FirewallEvent has no
    // counselor column and is not a clinical table; a member's subjectId
    // beside their therapist's id would re-link the two in exactly the place
    // the pseudonym exists to keep them apart. The id stays in the log line
    // above, where an operator chasing the signature can reach it.
    recordFirewallEvent({
      subjectId: context.subjectId,
      verdictKind: 'BAA_REQUIRED',
      ruleId: 'clinical-baa-gate',
      route: context.route,
    })
    return NextResponse.json(
      {
        code: 'BAA_REQUIRED',
        error:
          'This therapist is not able to take new sessions just yet, and it is nothing to do with you. Please choose another therapist, or contact support and we will sort it out.',
      },
      { status: 409 }
    )
  }

  return null
}
