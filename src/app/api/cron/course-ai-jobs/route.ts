import { NextResponse } from 'next/server'
import { runCourseAiJobs } from '@/lib/course-builder/ai-jobs'
import { handle, HttpError, constantTimeEqual } from '@/lib/course-builder/http'

export const maxDuration = 300

/**
 * Backstop for the course AI queue: resumes builds and reviews whose
 * in-request run was cut short (deploy, restart, a long course). Every minute,
 * with a budget under the timer's own timeout. Returns counts only.
 * Scheduled by deploy/systemd/myvow-cron-course-ai-jobs.timer.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || !constantTimeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
      throw new HttpError(401, 'Unauthorized')
    }
    return NextResponse.json(await runCourseAiJobs({ budgetMs: 50_000 }))
  })
}
