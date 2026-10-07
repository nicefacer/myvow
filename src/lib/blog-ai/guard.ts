/**
 * Shared guard for the blog AI routes (Slice 17): signed in (401), paid
 * `ai_content` feature (402 upgrade shape, as prayer-circles/groups), then a
 * per-user daily quota (429). Every step fails closed.
 *
 * Quota limits are env-tunable with defaults, read per request:
 *   BLOG_AI_DAILY_WRITES  default 20
 *   BLOG_AI_DAILY_IMAGES  default 20
 * Counted in-process per user over a rolling 24h window via the shared rate
 * limiter; an attempt counts whether or not the model call succeeds, because
 * a failed call still costs.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { requireActor, HttpError } from '@/lib/course-builder/http'
import type { CourseActor } from '@/lib/course-builder/access'
import { requireFeature } from '@/lib/plans'
import { rateLimit } from '@/lib/rate-limit'

const DAY_MS = 24 * 60 * 60 * 1000
const DEFAULT_DAILY = 20

export function dailyLimit(envName: 'BLOG_AI_DAILY_WRITES' | 'BLOG_AI_DAILY_IMAGES', env: NodeJS.ProcessEnv = process.env): number {
  const n = Number.parseInt(env[envName] ?? '', 10)
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_DAILY
}

/** Signed in (401) + paid ai_content (402 response). Returns the actor, or a Response to return as-is. */
export async function authorizeBlogAi(): Promise<{ actor: CourseActor } | { denied: Response }> {
  const actor = await requireActor()
  const gate = await requireFeature(actor.userId, 'ai_content')
  if (!gate.ok) return { denied: NextResponse.json(gate, { status: gate.status }) }
  return { actor }
}

/** Count one attempt against the user's daily quota; throws HttpError 429 when over. Call after validation. */
export function consumeBlogAiQuota(actor: CourseActor, kind: 'write' | 'image'): void {
  const limit = dailyLimit(kind === 'write' ? 'BLOG_AI_DAILY_WRITES' : 'BLOG_AI_DAILY_IMAGES')
  const { success } = rateLimit({ key: `blog-ai-${kind}:${actor.userId}`, limit, windowMs: DAY_MS })
  if (limit <= 0 || !success) throw new HttpError(429, "You have reached today's limit for AI blog tools. Try again tomorrow.")
}

/** Strip control chars, collapse whitespace, cap length. */
export function sanitizePrompt(input: string, max = 500): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}
