import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

/**
 * Records a screening decision.
 *
 * Fire-and-forget by design: a failure to write an audit row must never fail
 * the user's request. Someone in distress does not lose access to help because
 * a logging table is unavailable.
 *
 * Note what is absent -- the message itself. Storing "how do I hide assets
 * from my wife" verbatim would manufacture exactly the discoverable record
 * this control exists to avoid.
 */
export function recordFirewallEvent(input: {
  subjectId?: string | null
  verdictKind: string
  ruleId: string
  route: string
}): void {
  prisma.firewallEvent
    .create({
      data: {
        subjectId: input.subjectId ?? null,
        verdictKind: input.verdictKind,
        ruleId: input.ruleId,
        route: input.route,
      },
    })
    .catch((err) => console.error('[firewall] failed to record event', err))
}
