import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/lib/rate-limit'
import { clientIpFrom } from '@/lib/client-headers'
import { contactMessageSchema, recordContactMessage } from '@/lib/contact/contact-message'

/**
 * POST /api/contact
 *
 * Public: the person filling in the /contact form has no account. Two limits
 * apply. A per-IP, in-memory limit stops a burst from one client cheaply,
 * before the database is touched; a per-address limit in recordContactMessage
 * reads the table, so it holds across instances and restarts.
 *
 * Two request shapes, one set of rules. The page's script posts JSON and gets
 * JSON back. Before hydration, or with scripts off, the browser posts the form
 * itself (form-encoded); that caller gets a 303 back to /contact with a
 * one-word outcome, and never anything it submitted, in the URL. A contact
 * form carries free text about someone's marriage, so putting any of it in a
 * query string -- where it would reach server logs, the browser history and
 * any referrer -- is the one thing this must not do.
 *
 * Every response says plainly whether the message was stored. The failure this
 * form used to have was a lie: it thanked the sender and kept nothing. No
 * branch here reports success without a row.
 */

/** Per-IP: five submissions in ten minutes is generous for a human. */
const IP_LIMIT = 5
const IP_WINDOW_MS = 10 * 60 * 1000

type Outcome = 'sent' | 'invalid' | 'stale' | 'limited' | 'error' | 'unreadable'

const JSON_REPLY: Record<Outcome, { status: number; body: Record<string, unknown> }> = {
  sent: { status: 201, body: { ok: true } },
  invalid: { status: 400, body: { ok: false, error: 'Please check the highlighted fields.' } },
  // A stale page rendered a different collection notice than the one we would
  // record. Ask for a reload instead of storing a version they did not read.
  stale: {
    status: 409,
    body: { ok: false, error: 'This page is out of date. Please reload it and send your message again.' },
  },
  limited: {
    status: 429,
    body: {
      ok: false,
      error: 'Too many messages have been sent. Please wait a while before trying again.',
    },
  },
  error: {
    status: 500,
    body: {
      ok: false,
      error: 'Your message was not saved because of a problem on our side. Please try again later.',
    },
  },
  unreadable: { status: 400, body: { ok: false, error: 'The request could not be read.' } },
}

function isFormPost(request: NextRequest): boolean {
  const type = request.headers.get('content-type') ?? ''
  return type.startsWith('application/x-www-form-urlencoded') || type.startsWith('multipart/form-data')
}

function reply(request: NextRequest, outcome: Outcome, extra: Record<string, unknown> = {}) {
  if (isFormPost(request)) {
    const word = outcome === 'unreadable' ? 'invalid' : outcome
    const target = new URL(`/contact?sent=${word}#contact-form`, request.url)
    return NextResponse.redirect(target, 303)
  }
  const { status, body } = JSON_REPLY[outcome]
  return NextResponse.json({ ...body, ...extra }, { status })
}

async function readBody(request: NextRequest): Promise<unknown> {
  if (isFormPost(request)) {
    const form = await request.formData()
    const out: Record<string, string> = {}
    for (const [key, value] of form.entries()) {
      if (typeof value === 'string') out[key] = value
    }
    return out
  }
  return request.json()
}

export async function POST(request: NextRequest) {
  // Without a forwarded address every caller shares one bucket. That is the
  // safe direction for a public form: it can only refuse more, never less.
  const ip = clientIpFrom(request.headers) ?? 'unknown'
  if (!rateLimit({ key: `contact:${ip}`, limit: IP_LIMIT, windowMs: IP_WINDOW_MS }).success) {
    return reply(request, 'limited')
  }

  let body: unknown
  try {
    body = await readBody(request)
  } catch {
    return reply(request, 'unreadable')
  }

  const parsed = contactMessageSchema.safeParse(body)
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors
    if (fields.privacyNoticeVersion) return reply(request, 'stale')
    return reply(request, 'invalid', { fields: Object.keys(fields) })
  }

  try {
    const result = await recordContactMessage(parsed.data)
    return reply(request, result.ok ? 'sent' : 'limited')
  } catch (err) {
    // Logged by error name and code only. A Prisma message can echo the
    // arguments it was given, and a log is not where someone's name, address
    // and account of their marriage should end up.
    const code = (err as { code?: unknown } | null)?.code
    const name = err instanceof Error ? err.name : typeof err
    console.error('[contact] message could not be stored', { name, code })
    return reply(request, 'error')
  }
}
