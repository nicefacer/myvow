/**
 * The caller's address, as a key a rate limiter can safely count on.
 *
 * `x-forwarded-for` is a request header: anything on the public internet can
 * send whatever it likes in it. Every rate limit in this app used to be keyed
 * on the RAW header --
 *
 *   const ip = request.headers.get('x-forwarded-for') ?? 'unknown'
 *   rateLimit({ key: `register:${ip}`, limit: 5, windowMs: 60_000 })
 *
 * -- so one attacker sending a different `X-Forwarded-For` on each request got
 * a fresh, empty bucket every time and the limit counted to one, forever. The
 * limits on signup, password reset, email verification and the captcha
 * endpoints were all decorative.
 *
 * The header is a LIST, appended to left-to-right: each hop adds the address
 * it received the connection FROM. A client's own forged entries can
 * therefore only ever appear at the LEFT, and the entry our own edge appended
 * -- the real client, as our infrastructure saw it -- is at the RIGHT. So the
 * client is counted from the right, not the left:
 *
 *   X-Forwarded-For: <forged>, <forged>, <real client>
 *                                        ^ appended by our edge,
 *                                          TRUSTED_PROXY_HOPS = 1
 *
 * `TRUSTED_PROXY_HOPS` is how many proxies of OURS append to the header
 * before the app sees it: one reverse proxy or load balancer = 1, the
 * default. It must match the deployment, and it is a security setting --
 *
 *   too HIGH  reads past the start of the list, so every caller shares one
 *             bucket. Over-strict, but safe.
 *   too LOW   reads an entry the client supplied, which is the bug this
 *             module exists to fix.
 *
 * In particular, an app exposed DIRECTLY to the internet with no proxy in
 * front of it has no trustworthy entry in this header at all: there, the
 * value to count on is the socket address, not `x-forwarded-for`. Do not
 * leave the default of 1 on such a deployment.
 *
 * When the header cannot be trusted -- absent, malformed, or shorter than the
 * configured hop count -- this returns the single constant key
 * `UNKNOWN_IP_KEY` rather than anything derived from the request. That is
 * deliberate: an unparseable header must collapse every such caller into ONE
 * shared bucket, so a spoofer can only ever make the limit stricter for
 * itself, never mint a fresh one. The old `?? 'unknown'` fallback had the
 * right shape by accident; this makes it the rule.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** The bucket every caller whose address we cannot establish shares. */
export const UNKNOWN_IP_KEY = 'unknown'

/** Default: one reverse proxy / load balancer in front of the app. */
const DEFAULT_TRUSTED_PROXY_HOPS = 1

const IPV4_RE = /^(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])(\.(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])){3}$/

/**
 * Whether `value` is an address rather than arbitrary text.
 *
 * IPv6 is matched loosely on its alphabet and separator -- the point is to
 * reject a caller that put `; DROP` or 4KB of padding in the header, not to
 * validate every RFC 4291 form. An address that parses here but is not
 * routable is still only ever used as an opaque counting key.
 */
function isAddress(value: string): boolean {
  if (!value || value.length > 45) return false
  if (IPV4_RE.test(value)) return true
  // IPv6, optionally with a zone id, optionally IPv4-mapped.
  return /^[0-9a-f:]+(%[0-9a-z]+)?$/i.test(value) && value.includes(':')
}

/**
 * How many addresses our own infrastructure appends. Clamped to at least 1:
 * a deployment with no proxy at all does not populate the header, which the
 * caller below already handles by returning `UNKNOWN_IP_KEY`.
 */
function trustedProxyHops(): number {
  const raw = Number(process.env.TRUSTED_PROXY_HOPS)
  if (!Number.isInteger(raw) || raw < 1) return DEFAULT_TRUSTED_PROXY_HOPS
  return raw
}

/**
 * Collapses an IPv6 address to its /64 prefix.
 *
 * A single residential IPv6 allocation is routinely a /64 or larger, so
 * counting per full address would let one attacker walk through billions of
 * distinct keys at no cost. IPv4 is returned unchanged -- a /32 there is
 * already one host.
 */
function toBucket(address: string): string {
  if (!address.includes(':')) return address
  const bare = address.split('%')[0].toLowerCase()
  // Expand only as far as the first four groups, which is the /64.
  const [head] = bare.split('::')
  const groups = head.split(':').filter(Boolean).slice(0, 4)
  // A `::`-compressed address with fewer than four leading groups has zeros
  // in the rest of the prefix, so padding with '0' is the correct expansion.
  while (groups.length < 4) groups.push('0')
  return `${groups.join(':')}::/64`
}

/**
 * The rate-limiting key for this request's origin.
 *
 * Returns an address bucket when the forwarded header can be trusted, and the
 * shared `UNKNOWN_IP_KEY` when it cannot. Never returns anything a caller can
 * vary at will, which is the whole point.
 */
export function rateLimitIp(headers: Headers): string {
  const header = headers.get('x-forwarded-for')
  if (!header) return UNKNOWN_IP_KEY

  const list = header
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)

  // Counting from the right: the last entry is our edge, the one before it is
  // what that edge heard from, and so on. With `hops` proxies of ours, the
  // client sits `hops` places from the end.
  const index = list.length - trustedProxyHops()
  if (index < 0 || index >= list.length) return UNKNOWN_IP_KEY

  const candidate = list[index]
  if (!isAddress(candidate)) return UNKNOWN_IP_KEY
  return toBucket(candidate)
}
