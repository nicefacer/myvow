/**
 * @jest-environment node
 */

/**
 * Every endpoint either resolves its caller or is on the list of the ones that
 * deliberately do not.
 *
 * This app has ~370 route handlers and no central gate for them. The
 * middleware guards the portal page trees and /api/admin; every other
 * /api/* namespace reaches `if (!portal && !isAdminApi)` in
 * src/middleware.ts and is passed straight through. So each handler carries
 * its own credential check, and "all of them do" was, until this file, a fact
 * established by reading all of them -- true on the day it was checked and
 * one forgotten line away from being false at any point after.
 *
 * That is the failure this asserts away. A new route.ts that resolves no
 * caller fails the build, and the author's two ways out are to add a gate or
 * to add the path to PUBLIC_ENDPOINTS below with a reason -- which is a
 * deliberate, reviewable act rather than an omission nobody sees.
 *
 * WHAT THIS CAN AND CANNOT SEE. It reads source text, so it proves a gate is
 * CONSULTED, not that the handler refuses when the gate says no. A route that
 * calls getServerSession and then ignores the answer passes here. That is the
 * honest limit, and it is still worth having: the failure it catches is the
 * one that actually happens -- a handler written without any notion of a
 * caller at all -- while "consulted the session but used it wrongly" is
 * caught by the per-route integration suites beside this file, which make
 * real requests. Breadth here, depth there.
 *
 * The companion assertions cover the other half of the same question: not
 * "who is this" but "did another site cause this request", which no
 * per-handler gate can answer, because the session cookie is sent either way.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }))

import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { middleware } from '@/middleware'
import { isSameOriginRequest, isMachineNamespace } from '@/lib/security/same-origin'

const asToken = getToken as unknown as jest.Mock

const ROOT = join(__dirname, '..')
const source = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

/**
 * The symbols that resolve who is calling.
 *
 * Each one either reads the session and looks the caller up in the database,
 * or verifies a machine credential (the cron bearer token, a church's SCIM
 * token, a webhook signature). A route that mentions none of them, directly
 * or through one of its own helpers, has no idea who it is talking to.
 *
 * Adding a name here widens what counts as a gate, so a new entry should be
 * something that genuinely refuses an unidentified caller -- not a helper
 * that merely happens to sit next to one.
 */
const GATES = [
  // Session -> database, via the shared wrappers.
  'requireActor',
  'requireOwnerProfile',
  'requireOwnerForum',
  'requireForumViewer',
  'requireAdminSession',
  'requireShopAdmin',
  'requireAdmin',
  'requireCoach',
  'requireChurch',
  'requireUser',
  'requireOversightUser',
  'currentCourseActor',
  'currentTestimonialUserId',
  'sessionCoachUser',
  'workspaceUser',
  'authorizeBlogAi',
  'staffUserIdFrom',
  // Session read directly in the handler.
  'getServerSession',
  'userFromSession',
  'sessionUser',
  'currentUser',
  // Machine credentials.
  'isCronAuthorized',
  'constantTimeEqual',
  'guardScim',
  'authenticateScim',
  'verifyWebhookSignature',
  'WebhookReceiver',
  'constructEvent',
]

/**
 * The endpoints that answer an unidentified caller on purpose, and why.
 *
 * Every entry is one of three things: a door someone with no account has to
 * be able to knock on (registration, password reset, the captcha that guards
 * them), a public read (the course catalogue, the events list, a certificate
 * someone was asked to verify), or a write whose own credential is the
 * payload rather than a session (an invite token, a bcrypt-checked page
 * password). All of them are rate limited.
 *
 * The reason is part of the entry because the list is the argument. A path
 * here with "public" as its justification is not reviewable; one that says
 * what an anonymous caller is allowed to do, and what stops them doing it
 * repeatedly, is.
 */
const PUBLIC_ENDPOINTS: Record<string, { methods: string[]; why: string }> = {
  'api/health': {
    methods: ['GET'],
    why: 'Liveness, and readiness with ?deep=1. The Dockerfile HEALTHCHECK, the deploy post-release check and the pipeline monitor-and-rollback stage all call it with no session. Answers status, the release SHA (public already -- it is the image tag) and database ok/unreachable: no hostnames, no error text, no dependency versions.',
  },
  'api/auth/[...nextauth]': {
    methods: ['GET', 'POST'],
    why: 'NextAuth itself -- the thing that issues the session. Carries its own double-submit CSRF token.',
  },
  'api/auth/register': {
    methods: ['POST'],
    why: 'Sign-up. Captcha token plus a per-IP rate limit; creates an unverified account only.',
  },
  'api/auth/verify-email': {
    methods: ['POST', 'PUT'],
    why: 'Confirms an address from a mailed token. The token is the credential; nobody has a session yet.',
  },
  'api/auth/forgot-password': {
    methods: ['POST'],
    why: 'Mails a reset token to an address on file. Rate limited, and answers the same either way.',
  },
  'api/auth/reset-password': {
    methods: ['POST'],
    why: 'Consumes a mailed reset token. Revokes trusted devices on success.',
  },
  'api/auth/captcha-check': {
    methods: ['POST'],
    why: 'Verifies a Cap token for the signed-out forms above.',
  },
  'api/cap/challenge': {
    methods: ['GET', 'POST'],
    why: 'Issues the captcha challenge the signed-out forms solve. Rate limited per IP.',
  },
  'api/cap/redeem': {
    methods: ['POST'],
    why: 'Redeems a solved captcha challenge for a token. Rate limited per IP.',
  },
  'api/access/unlock': {
    methods: ['POST'],
    why: 'Password-gated preview pages. bcrypt against the invited grants, 5 attempts per IP per 15 min.',
  },
  'api/certificates/verify/[token]': {
    methods: ['GET'],
    why: 'A certificate holder gives this link to a third party to check. Returns the public view only.',
  },
  'api/contact': {
    methods: ['POST'],
    why: 'Contact form: reaching the company cannot require an account. Stores one message row, rate limited per IP.',
  },
  'api/chatrestore/contact': {
    methods: ['POST'],
    why: "ChatRestore's own contact form. Rate limited per IP and per address.",
  },
  'api/church/briefing-requests': {
    methods: ['POST'],
    why: 'A church asks to be contacted. Rate limited per IP.',
  },
  'api/newsletter/subscribe': {
    methods: ['POST'],
    why: 'Double opt-in: this only mails a confirmation link. Rate limited per IP and per address.',
  },
  'api/newsletter/confirm': {
    methods: ['POST'],
    why: 'Consumes the mailed confirmation token. The token is the credential.',
  },
  'api/courses': {
    methods: ['GET'],
    why: 'Published course catalogue -- the page a visitor browses before signing up.',
  },
  'api/learn': {
    methods: ['GET'],
    why: 'Published course catalogue for the learner-facing tree (listPublicCourses).',
  },
  'api/programs': {
    methods: ['GET'],
    why: 'Published programme list -- marketing copy a visitor reads before joining. No per-member data in the response.',
  },
  'api/products': {
    methods: ['GET'],
    why: 'Shop catalogue. The writes in this file do go through requireActor.',
  },
  'api/events': {
    methods: ['GET'],
    why: 'PUBLISHED events only, which is the public calendar. Registration (POST) is gated.',
  },
  'api/groups/directory': {
    methods: ['GET'],
    why: 'LISTED groups only: name, state, counts. No member identity, no post content.',
  },
  'api/volunteers': {
    methods: ['GET'],
    why: 'Pseudonymous volunteer directory: id, avatar and counts. Names and emails are revealed elsewhere, on demand and recorded.',
  },
  'api/search': {
    methods: ['GET'],
    why: 'Searches published content only. Rate limited per IP.',
  },
  'api/coach/[handle]/slots': {
    methods: ['GET'],
    why: 'A coach publishes their open slots so someone can pick one before booking. Booking itself is gated.',
  },
  'api/coach/storefront-events': {
    methods: ['POST'],
    why: 'Storefront view/click counter. Writes a counter row and nothing else. Rate limited per IP.',
  },
  'api/shop/quote': {
    methods: ['POST'],
    why: 'Prices a cart server-side so the browser cannot invent a price. Moves no money, stores nothing. Rate limited per IP.',
  },
  'api/counseling/retainers/terms': {
    methods: ['GET'],
    why: 'The retainer terms text a buyer must be able to read before agreeing to it.',
  },
  'api/training/subscription': {
    methods: ['GET'],
    why: 'Static price and terms text. The POST that subscribes is gated.',
  },
  'api/orders': {
    methods: ['POST'],
    why: 'Hard 410 with no side effect: orders are placed through /api/checkout. GET is gated.',
  },
  'r/[code]': {
    methods: ['GET'],
    why: 'Referral link. Records a click and redirects; a referral click is by definition made by someone with no account.',
  },
}

// --- Source analysis -------------------------------------------------------

/** The `{...}` block beginning at the first brace at or after `from`. */
function blockAt(src: string, from: number): string {
  const open = src.indexOf('{', from)
  if (open < 0) return ''
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) return src.slice(open, i + 1)
    }
  }
  return src.slice(open)
}

/** The index just past the balanced `(...)` beginning at or after `from`. */
function afterParens(src: string, from: number): number {
  const open = src.indexOf('(', from)
  if (open < 0) return -1
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')') {
      depth--
      if (depth === 0) return i + 1
    }
  }
  return -1
}

/**
 * The body of the function whose signature starts at `signatureIdx`.
 *
 * The first brace after the parameter list is not always the body: a return
 * type can contain one, as in `): Promise<{ id: string } | null> {`. So the
 * body is the first brace that is not nested inside angle brackets, with
 * `=>` stepped over so an arrow does not close one.
 */
function functionBody(src: string, signatureIdx: number): string {
  const afterSignature = afterParens(src, signatureIdx)
  if (afterSignature < 0) return ''
  let angle = 0
  for (let i = afterSignature; i < src.length; i++) {
    if (src[i] === '=' && src[i + 1] === '>') {
      i++
      continue
    }
    if (src[i] === '<') angle++
    else if (src[i] === '>') angle = Math.max(0, angle - 1)
    else if (src[i] === '{' && angle === 0) return blockAt(src, i)
  }
  return ''
}

/** Every named function and arrow const in the file, with its body. */
function declarations(src: string): Map<string, string> {
  const found = new Map<string, string>()
  const fn = /(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*(?:<[^>]*>)?\s*\(/g
  let m: RegExpExecArray | null
  while ((m = fn.exec(src))) {
    found.set(m[1], functionBody(src, m.index + m[0].length - 1))
  }
  const arrow = /(?:^|\n)\s*(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*(?::[^=]*)?=\s*(?:async\s*)?\(/g
  while ((m = arrow.exec(src))) {
    if (!found.has(m[1])) found.set(m[1], functionBody(src, m.index + m[0].length - 1))
  }
  return found
}

/**
 * The gate names this file's handlers can reach: the imported gates, plus
 * every local helper that reaches one, transitively.
 *
 * Most handlers in this repository call a one-line local helper -- `caller()`,
 * `me()`, `staffUser()`, `actingCounselor()` -- rather than the gate itself,
 * so without the closure almost every route would read as ungated.
 */
function reachableGates(src: string): string[] {
  const decls = declarations(src)
  const gates = new Set(GATES.filter((g) => src.includes(g)))
  // Bounded rather than while(true): helper chains in this repository are two
  // or three deep, and a bound means a pathological file cannot hang the suite.
  for (let pass = 0; pass < 8; pass++) {
    let grew = false
    for (const [name, body] of decls) {
      if (gates.has(name)) continue
      if ([...gates].some((g) => body.includes(g))) {
        gates.add(name)
        grew = true
      }
    }
    if (!grew) break
  }
  return [...gates]
}

function routeFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const next = `${dir}/${entry.name}`
    if (entry.isDirectory()) routeFiles(next, out)
    else if (entry.name === 'route.ts') out.push(next)
  }
  return out
}

interface Handler {
  /** The route, as a URL-shaped path: `api/coach/products/[productId]`. */
  route: string
  method: string
  gated: boolean
}

function handlers(): Handler[] {
  const files = [...routeFiles('src/app/api'), ...routeFiles('src/app/r')]
  const found: Handler[] = []

  for (const file of files.sort()) {
    const src = source(file)
    const gates = reachableGates(src)
    const route = file.replace('src/app/', '').replace('/route.ts', '')

    for (const method of HTTP_METHODS) {
      const declared = new RegExp(
        `export\\s+(?:async\\s+)?(?:function\\s+${method}\\s*\\(|const\\s+${method}\\s*[:=])`
      )
      const idx = src.search(declared)

      if (idx >= 0) {
        const body = functionBody(src, idx)
        found.push({ route, method, gated: gates.some((g) => body.includes(g)) })
        continue
      }

      // `export { handler as GET, handler as POST }` -- the NextAuth route.
      // Judged on the whole file, since there is no body of its own to read.
      if (new RegExp(`export\\s*\\{[^}]*\\bas\\s+${method}\\b`).test(src)) {
        found.push({ route, method, gated: gates.length > 0 })
      }
    }
  }
  return found
}

const ALL_HANDLERS = handlers()

/** `api/checkout POST`, the form the assertions below report failures in. */
const label = (h: Handler) => `${h.route} ${h.method}`

function isAllowed(h: Handler): boolean {
  return PUBLIC_ENDPOINTS[h.route]?.methods.includes(h.method) ?? false
}

describe('the endpoint inventory', () => {
  it('finds every route handler in the app', () => {
    // A floor, not an exact count: it fails if the walk silently stops
    // finding routes (a renamed directory, a changed extension), which would
    // otherwise make every assertion below vacuously true.
    expect(ALL_HANDLERS.length).toBeGreaterThan(400)
    expect(ALL_HANDLERS.filter((h) => h.route === 'api/webhooks/stripe').length).toBe(1)
  })

  it('reads a handler body without being fooled by a destructured parameter', () => {
    // The bug this guards, which made 200 gated routes look ungated: the body
    // of `export async function GET(_req, { params }: Params)` is not the
    // first brace after the name -- that is the parameter pattern.
    const h = ALL_HANDLERS.find((x) => x.route === 'api/coach/products/[productId]' && x.method === 'PATCH')
    expect(h).toBeDefined()
    expect(h!.gated).toBe(true)
  })

  it('credits a gate reached through a local helper', () => {
    // /api/addons calls `caller()`, which calls getServerSession.
    const h = ALL_HANDLERS.find((x) => x.route === 'api/addons' && x.method === 'GET')
    expect(h).toBeDefined()
    expect(h!.gated).toBe(true)
  })
})

describe('every endpoint', () => {
  it('either resolves its caller or is listed as deliberately public', () => {
    const unexplained = ALL_HANDLERS.filter((h) => !h.gated && !isAllowed(h)).map(label)

    // The message an author sees when their new route fails this.
    expect(unexplained).toEqual([])
  })

  it('that moves money resolves its caller', () => {
    // Stated separately from the sweep above so it cannot be satisfied by
    // adding a path to PUBLIC_ENDPOINTS. The payment surface is the reason
    // this file exists; it is not open to an allowlist entry.
    //
    // /api/webhooks and /api/cron are money paths whose caller is a machine:
    // Stripe's signature and the CRON_SECRET bearer are their credentials,
    // both of which count as gates above, so they are included here too.
    const MONEY = [
      'api/checkout',
      'api/stripe/',
      'api/boost/payment',
      'api/wallet',
      'api/shop/withdraw',
      'api/shop/payout-account',
      'api/shop/seller',
      'api/refunds/',
      'api/payroll',
      'api/admin/money/',
      'api/admin/wallets',
      'api/counseling/booking',
      'api/counseling/packages',
      'api/counseling/retainers/',
      'api/webhooks/',
      'api/cron/',
    ]
    const moneyHandlers = ALL_HANDLERS.filter((h) => MONEY.some((p) => h.route.startsWith(p)))

    expect(moneyHandlers.length).toBeGreaterThan(20)
    // /api/counseling/retainers/terms is the one read in this set that is
    // published on purpose (the terms a buyer agrees to), so it is excluded
    // by name rather than by prefix.
    const mustBeGated = moneyHandlers.filter((h) => h.route !== 'api/counseling/retainers/terms')
    expect(mustBeGated.filter((h) => !h.gated).map(label)).toEqual([])
  })

  it('under /api/admin has a gate of its own and not only the middleware', () => {
    // Middleware puts an ADMIN floor on this namespace, but it is one matcher
    // in one framework mechanism reading the JWT. src/lib/security/admin-guard.ts
    // says why that cannot be an admin path's only gate; this is that rule,
    // asserted for the whole namespace instead of per route.
    const admin = ALL_HANDLERS.filter((h) => h.route.startsWith('api/admin/'))
    expect(admin.length).toBeGreaterThan(60)
    expect(admin.filter((h) => !h.gated).map(label)).toEqual([])
  })
})

describe('the public endpoint list', () => {
  it('names no route that does not exist', () => {
    // A stale entry is a standing permission for a path that may come back
    // later meaning something else entirely.
    const routes = new Set(ALL_HANDLERS.map((h) => h.route))
    expect(Object.keys(PUBLIC_ENDPOINTS).filter((r) => !routes.has(r))).toEqual([])
  })

  it('names no method that does not exist on its route', () => {
    const existing = new Set(ALL_HANDLERS.map(label))
    const stale: string[] = []
    for (const [route, entry] of Object.entries(PUBLIC_ENDPOINTS)) {
      for (const method of entry.methods) {
        if (!existing.has(`${route} ${method}`)) stale.push(`${route} ${method}`)
      }
    }
    expect(stale).toEqual([])
  })

  it('holds no entry that has since been given a gate', () => {
    // Keeps the list shrinking rather than growing: once a route starts
    // resolving its caller, its exemption has to go, or the list stops
    // describing the app and becomes a place where things are quietly parked.
    const nowGated = ALL_HANDLERS.filter((h) => h.gated && isAllowed(h)).map(label)
    expect(nowGated).toEqual([])
  })

  it('says why each entry is public', () => {
    for (const [route, entry] of Object.entries(PUBLIC_ENDPOINTS)) {
      expect(entry.methods.length).toBeGreaterThan(0)
      // Long enough to be an argument rather than a label. "public" does not
      // pass; naming what an anonymous caller may do, and what limits them,
      // does.
      expect(entry.why.length).toBeGreaterThan(40)
      expect(entry.why).not.toMatch(/^public\.?$/i)
      expect(route.startsWith('api/') || route.startsWith('r/')).toBe(true)
    }
  })
})

// --- Cross-site requests ---------------------------------------------------

describe('the session cookie', () => {
  const auth = source('src/lib/auth.ts')

  it('is declared httpOnly, lax and secure rather than inheriting them', () => {
    // These were all NextAuth defaults, which is the problem: the app's whole
    // CSRF posture rested on a dependency's default, asserted nowhere. A
    // minor-version change to it, or anyone adding a `cookies:` block for an
    // unrelated reason, would have removed it in silence.
    const block = auth.slice(auth.indexOf('cookies: {'), auth.indexOf('pages: {'))
    expect(block).not.toBe('')
    expect(block).toContain('httpOnly: true')
    expect(block).toContain("sameSite: 'lax'")
    expect(block).toContain("secure: process.env.NODE_ENV === 'production'")
  })

  it('is never declared sameSite none', () => {
    expect(auth).not.toContain("sameSite: 'none'")
    expect(auth).not.toContain('sameSite: "none"')
  })
})

describe('the same-origin check', () => {
  const request = (init: { method: string; path?: string; headers?: Record<string, string> }) => ({
    method: init.method,
    headers: new Headers(init.headers ?? {}),
    nextUrl: { pathname: init.path ?? '/api/checkout' },
  })

  it('passes a read, whoever caused it', () => {
    // A cross-site GET is not the attack: it changes nothing, and refusing it
    // would break every inbound link to this app.
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(
        isSameOriginRequest(request({ method, headers: { origin: 'https://evil.test', host: 'myvow.online' } }))
      ).toBe(true)
    }
  })

  it('passes a write from a page on the same host', () => {
    expect(
      isSameOriginRequest(
        request({ method: 'POST', headers: { origin: 'https://myvow.online', host: 'myvow.online' } })
      )
    ).toBe(true)
  })

  it('refuses a write from another site', () => {
    expect(
      isSameOriginRequest(
        request({ method: 'POST', headers: { origin: 'https://evil.test', host: 'myvow.online' } })
      )
    ).toBe(false)
  })

  it('refuses a write whose origin is opaque', () => {
    // A sandboxed iframe sends the literal string "null". That is not this
    // host, so it is refused -- the safe direction.
    expect(
      isSameOriginRequest(request({ method: 'POST', headers: { origin: 'null', host: 'myvow.online' } }))
    ).toBe(false)
  })

  it('treats each product subdomain as its own origin', () => {
    // The session cookie is set on the exact host, and CSP connect-src is
    // 'self', so a page on one of these never legitimately writes to another.
    expect(
      isSameOriginRequest(
        request({
          method: 'POST',
          headers: { origin: 'https://chatrestore.myvow.online', host: 'myvow.online' },
        })
      )
    ).toBe(false)
    expect(
      isSameOriginRequest(
        request({
          method: 'POST',
          headers: {
            origin: 'https://chatrestore.myvow.online',
            host: 'chatrestore.myvow.online',
          },
        })
      )
    ).toBe(true)
  })

  it('accepts the host a reverse proxy rewrote', () => {
    expect(
      isSameOriginRequest(
        request({
          method: 'POST',
          headers: {
            origin: 'https://myvow.online',
            host: 'app-internal:3000',
            'x-forwarded-host': 'myvow.online',
          },
        })
      )
    ).toBe(true)
  })

  it('passes a write that carries no origin at all', () => {
    // curl in a runbook, a deploy script. A browser always sends the header
    // for an unsafe method and cannot be made not to, so this costs nothing
    // against the attack and keeps the operational paths in deploy/ working.
    // Such a request still meets its handler's own credential check.
    expect(isSameOriginRequest(request({ method: 'POST', headers: { host: 'myvow.online' } }))).toBe(true)
  })

  it('exempts exactly the namespaces whose callers are machines', () => {
    for (const path of ['/api/webhooks/stripe', '/api/cron/friday-settlement', '/api/scim/v2/Users', '/api/auth/signin']) {
      expect(isMachineNamespace(path)).toBe(true)
      expect(
        isSameOriginRequest(
          request({ method: 'POST', path, headers: { origin: 'https://stripe.com', host: 'myvow.online' } })
        )
      ).toBe(true)
    }
    // Not a prefix match on a bare string: /api/authsomething is not /api/auth.
    expect(isMachineNamespace('/api/authorise')).toBe(false)
    expect(isMachineNamespace('/api/checkout')).toBe(false)
    expect(isMachineNamespace('/api/admin/money/payouts/initiate')).toBe(false)
  })
})

describe('the middleware', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    // Signed in and stepped up: the point is that a valid session is not
    // enough when the request came from somewhere else.
    asToken.mockResolvedValue({
      email: 'member@example.test',
      id: 'user-1',
      role: 'MEMBER',
      loginVerified: true,
    })
  })

  const post = (path: string, headers: Record<string, string>) =>
    middleware(
      new NextRequest(`http://myvow.online${path}`, { method: 'POST', headers })
    )

  it('refuses a cross-site write before any handler sees it', async () => {
    const res = await post('/api/checkout', { origin: 'https://evil.test', host: 'myvow.online' })
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toEqual({ error: 'Cross-site request refused' })
  })

  it('refuses one aimed at the money endpoints in particular', async () => {
    for (const path of [
      '/api/shop/withdraw',
      '/api/admin/money/payouts/initiate',
      '/api/coach/products/p1/checkout',
      '/api/stripe/checkout',
    ]) {
      const res = await post(path, { origin: 'https://evil.test', host: 'myvow.online' })
      expect({ path, status: res.status }).toEqual({ path, status: 403 })
    }
  })

  it('lets the same site through to the handler', async () => {
    const res = await post('/api/checkout', { origin: 'http://myvow.online', host: 'myvow.online' })
    expect(res.status).not.toBe(403)
  })

  it('still stamps the content security policy onto a refusal', async () => {
    // routeRequest returns the 403, and middleware() wraps every exit; a
    // refusal that lost the header would be the one response in the app
    // without it.
    const res = await post('/api/checkout', { origin: 'https://evil.test', host: 'myvow.online' })
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'")
  })

  it('lets Stripe post to its webhook from its own origin', async () => {
    const res = await post('/api/webhooks/stripe', { origin: 'https://stripe.com', host: 'myvow.online' })
    expect(res.status).not.toBe(403)
  })

  it('runs the check before the subdomain rewrite', async () => {
    // A cross-site write should stop, not be rewritten into a product tree
    // and have a portal role resolved for it.
    const res = await middleware(
      new NextRequest('http://chatrestore.myvow.online/api/checkout', {
        method: 'POST',
        headers: { origin: 'https://evil.test', host: 'chatrestore.myvow.online' },
      })
    )
    expect(res.status).toBe(403)
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
  })

  it('calls the check from the routing entry point', () => {
    // Read rather than inferred: the assertions above would all still pass if
    // the call were moved below the portal checks, and the reason it is above
    // them is that a cross-site write should not be routed at all.
    const mw = source('src/middleware.ts')
    expect(mw).toContain('isSameOriginRequest')
    expect(mw.indexOf('isSameOriginRequest(request)')).toBeLessThan(mw.indexOf('const portal = PORTALS.find'))
  })
})
