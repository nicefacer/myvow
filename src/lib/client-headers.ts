/**
 * The client's address and agent, cut to fit the columns that store them.
 *
 * Every table that keeps this as evidence declares `VarChar(45)` for the
 * address and `VarChar(300)` for the agent. Passing the header through
 * untrimmed is not a cosmetic problem: Postgres raises 22001 rather than
 * truncating, Prisma turns that into P2000, and the write fails.
 *
 * Where the write IS the evidence, that failure is permanent for one party at
 * a time. A member whose proxy sends a long `x-forwarded-for` can never record
 * an acknowledgement, so every clinical session is refused for want of a notice
 * they tried to accept; a counselor in the same position can never sign, so
 * every match is refused. Nothing counts either, because the failure is a 500
 * rather than a refusal.
 *
 * Splitting on the comma is not enough on its own. `x-forwarded-for` is a list,
 * so two IPv6 hops overflow 45 characters between them -- but a single
 * comma-free token can be longer than 45 characters all by itself, and a
 * caller that only splits still fails on it.
 */

/** Widths declared by every model that stores these. Kept here so one edit moves both. */
const IP_MAX = 45
const AGENT_MAX = 300

/**
 * The first hop in `x-forwarded-for`, trimmed and cut to fit.
 *
 * The first entry is the client as the nearest trusted proxy saw it; later
 * entries are the proxies themselves.
 */
export function clientIpFrom(headers: Headers): string | null {
  const first = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return first ? first.slice(0, IP_MAX) : null
}

/** The user agent, cut to fit. */
export function userAgentFrom(headers: Headers): string | null {
  const agent = headers.get('user-agent')?.trim()
  return agent ? agent.slice(0, AGENT_MAX) : null
}
