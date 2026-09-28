/**
 * Kick the AI job runner after a response has been sent, so a queued build
 * starts at once instead of waiting for the next cron tick. Uses Next's
 * `after`, which keeps the work alive on the long-running Node server this
 * app is deployed as. The cron route is the backstop if the process restarts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { after } from 'next/server'
import { runCourseAiJobs } from './ai-jobs'

/** Per kick, stay well inside a request's lifetime; the cron picks up the rest. */
export const AFTER_BUDGET_MS = 4 * 60 * 1000

export function kickCourseAiJobs(): void {
  after(async () => {
    try {
      await runCourseAiJobs({ budgetMs: AFTER_BUDGET_MS })
    } catch (err) {
      console.error('[course-ai] background run failed', err instanceof Error ? err.name : typeof err)
    }
  })
}
