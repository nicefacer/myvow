/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: jest.fn() } } }))
jest.mock('@/lib/course-builder/ai-run', () => ({ kickCourseAiJobs: jest.fn() }))
jest.mock('@/lib/course-builder/ai-jobs', () => ({
  generateOutline: jest.fn(),
  startCourseBuild: jest.fn(),
  generateActivity: jest.fn(),
  rewrite: jest.fn(),
  startCourseReview: jest.fn(),
  runCourseAiJobs: jest.fn(),
}))

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import * as jobs from '@/lib/course-builder/ai-jobs'
import { kickCourseAiJobs } from '@/lib/course-builder/ai-run'
import { CourseAiOutputError, CourseAiUnavailableError } from '@/lib/ai/agents'
import { POST as outlineRoute } from '@/app/api/coach/courses/ai/outline/route'
import { POST as buildRoute } from '@/app/api/coach/courses/ai/build/route'
import { POST as activityRoute } from '@/app/api/coach/courses/[courseId]/ai/activity/route'
import { POST as reviewRoute } from '@/app/api/coach/courses/[courseId]/ai/review/route'
import { POST as cronRoute } from '@/app/api/cron/course-ai-jobs/route'

const COURSE = '11111111-1111-4111-8111-111111111111'
const post = (body: unknown) => new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body) })
const params = { params: Promise.resolve({ courseId: COURSE }) }

beforeEach(() => {
  jest.clearAllMocks()
  ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'u1' } })
  ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'u1', role: 'COACH', isActive: true, status: 'ACTIVE', deletedAt: null })
})

describe('course AI routes', () => {
  it('validate the outline request', async () => {
    const res = await outlineRoute(post({ prompt: 'short', sectionCount: 3, lessonsPerSection: 2 }))
    expect(res.status).toBe(400)
    expect((await outlineRoute(post({ prompt: 'A proper description of the course', sectionCount: 99, lessonsPerSection: 2 }))).status).toBe(400)
    expect(jobs.generateOutline).not.toHaveBeenCalled()
  })

  it('say AI is unavailable (503) rather than inventing content', async () => {
    ;(jobs.generateOutline as jest.Mock).mockRejectedValue(new CourseAiUnavailableError())
    const res = await outlineRoute(post({ prompt: 'A proper description of the course', sectionCount: 3, lessonsPerSection: 2 }))
    expect(res.status).toBe(503)
    expect((await res.json()).error).toMatch(/not available/)
  })

  it('report an unusable model reply as 502', async () => {
    ;(jobs.generateActivity as jest.Mock).mockRejectedValue(new CourseAiOutputError('x'))
    const res = await activityRoute(post({ expectedVersion: 1, lessonId: COURSE, type: 'QUIZ' }), params)
    expect(res.status).toBe(502)
  })

  it('refuse VIDEO: a recording cannot be generated', async () => {
    const res = await activityRoute(post({ expectedVersion: 1, lessonId: COURSE, type: 'VIDEO' }), params)
    expect(res.status).toBe(400)
  })

  it('queue a build and start the runner after responding', async () => {
    ;(jobs.startCourseBuild as jest.Mock).mockResolvedValue({ courseId: COURSE, jobId: 'j' })
    const res = await buildRoute(post({ outline: {}, activityTypes: ['QUIZ'], wordsPerLesson: 800 }))
    expect(res.status).toBe(201)
    expect(kickCourseAiJobs).toHaveBeenCalledTimes(1)
  })

  it('queue a review', async () => {
    ;(jobs.startCourseReview as jest.Mock).mockResolvedValue({ jobId: 'j' })
    const res = await reviewRoute(new Request('http://localhost/x', { method: 'POST' }), params)
    expect(res.status).toBe(202)
    expect(kickCourseAiJobs).toHaveBeenCalled()
  })

  it('guard the cron with the bearer secret', async () => {
    const saved = process.env.CRON_SECRET
    process.env.CRON_SECRET = 's3cret'
    try {
      expect((await cronRoute(new Request('http://localhost/x', { method: 'POST', headers: { authorization: 'Bearer nope' } }))).status).toBe(401)
      ;(jobs.runCourseAiJobs as jest.Mock).mockResolvedValue({ steps: 3, finished: 1 })
      const ok = await cronRoute(new Request('http://localhost/x', { method: 'POST', headers: { authorization: 'Bearer s3cret' } }))
      expect(ok.status).toBe(200)
      expect(await ok.json()).toEqual({ steps: 3, finished: 1 })
    } finally {
      process.env.CRON_SECRET = saved
    }
  })
})
