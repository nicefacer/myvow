/**
 * Shared plumbing for the course-builder and media route handlers: resolve
 * the actor, parse JSON bodies with a zod schema, rate-limit writes, and map
 * domain errors onto HTTP responses without leaking internals.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import type { z } from 'zod'
import { timingSafeEqual } from 'crypto'
import { rateLimit } from '@/lib/rate-limit'
import { currentCourseActor, type CourseActor } from './access'
import { CourseBuilderError } from './repository'
import { MediaError } from '@/lib/storage/media-service'
import { ObjectStoreError, ObjectStoreNotConfiguredError } from '@/lib/storage/object-store'
import { CourseAiOutputError, CourseAiUnavailableError } from '@/lib/ai/agents'

export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function requireActor(): Promise<CourseActor> {
  const actor = await currentCourseActor()
  if (!actor) throw new HttpError(401, 'Sign in to continue.')
  return actor
}

/** Writes per user per minute across the builder: generous for autosave, a ceiling for scripts. */
export const BUILDER_WRITES_PER_MINUTE = 240

export function limitWrites(actor: CourseActor, bucket = 'course-builder', limit = BUILDER_WRITES_PER_MINUTE) {
  const { success } = rateLimit({ key: `${bucket}:${actor.userId}`, limit, windowMs: 60_000 })
  if (!success) throw new HttpError(429, 'Too many changes in a short time. Wait a moment and try again.')
}

export async function parseBody<S extends z.ZodTypeAny>(req: Request, schema: S): Promise<z.infer<S>> {
  const raw = await req.json().catch(() => undefined)
  if (raw === undefined) throw new HttpError(400, 'Expected a JSON body.')
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue?.path?.length ? ` (${issue.path.join('.')})` : ''
    throw new HttpError(400, `${issue?.message ?? 'Invalid request'}${where}`)
  }
  return parsed.data
}

/** `?v=<version>` for DELETE requests, which carry no body. */
export function versionFromQuery(req: Request): number {
  const v = Number.parseInt(new URL(req.url).searchParams.get('v') ?? '', 10)
  if (!Number.isInteger(v) || v < 1) throw new HttpError(400, 'Missing course version.')
  return v
}

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof HttpError || err instanceof CourseBuilderError || err instanceof MediaError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    if (err instanceof CourseAiUnavailableError) {
      return NextResponse.json({ error: 'AI course tools are not available right now.' }, { status: 503 })
    }
    if (err instanceof CourseAiOutputError) {
      return NextResponse.json({ error: 'The AI could not produce a usable draft. Please try again.' }, { status: 502 })
    }
    if (err instanceof ObjectStoreNotConfiguredError) {
      console.error('[course-builder] object storage not configured')
      return NextResponse.json({ error: 'File uploads are not available right now.' }, { status: 503 })
    }
    if (err instanceof ObjectStoreError) {
      console.error('[course-builder] object storage failure', err.operation, err.statusCode)
      return NextResponse.json({ error: 'File storage is temporarily unavailable.' }, { status: 502 })
    }
    // Name and driver code only: a raw message can carry a connection string
    // or a signed URL, and this log is read by more people than the database.
    const code = (err as { code?: unknown })?.code
    console.error('[course-builder] unexpected error', err instanceof Error ? err.name : typeof err, typeof code === 'string' ? code : '')
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}

/** String comparison whose time does not depend on where the strings differ. */
export function constantTimeEqual(given: string, expected: string): boolean {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Constant-time check of the cron bearer token. */
export function isCronAuthorized(req: Request, env: NodeJS.ProcessEnv = process.env): boolean {
  const secret = env.CRON_SECRET
  if (!secret) return false
  return constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)
}
