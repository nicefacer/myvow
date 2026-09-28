/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    coachCourse: { findMany: jest.fn(), create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
    mediaObject: { findUnique: jest.fn() },
    coachCourseAiJob: { count: jest.fn().mockResolvedValue(0) },
    $transaction: jest.fn(),
  },
}))

import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { GET as listCourses, POST as createCourseRoute } from '@/app/api/coach/courses/route'
import { PATCH as patchCourse } from '@/app/api/coach/courses/[courseId]/route'
import { POST as importRoute } from '@/app/api/coach/courses/import/route'
import { GET as mediaGet } from '@/app/api/media/objects/[mediaId]/route'
import { POST as cronCleanup } from '@/app/api/cron/media-cleanup/route'
import { isCronAuthorized } from '@/lib/course-builder/http'

const p = prisma as any
const session = getServerSession as jest.Mock
const COURSE = '11111111-1111-4111-8111-111111111111'

function signIn(role = 'COACH', status = 'ACTIVE') {
  session.mockResolvedValue({ user: { id: 'u1', email: 'c@example.com' } })
  p.user.findUnique.mockResolvedValue({ id: 'u1', role, isActive: status === 'ACTIVE', status, deletedAt: null })
}

const json = (body: unknown) => new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  jest.clearAllMocks()
  p.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(p))
})

describe('authentication', () => {
  it('401s without a session', async () => {
    session.mockResolvedValue(null)
    expect((await listCourses()).status).toBe(401)
  })

  it('401s a suspended account even with a valid session', async () => {
    signIn('COACH', 'SUSPENDED')
    expect((await listCourses()).status).toBe(401)
  })

  it('403s a member trying to create a course', async () => {
    signIn('MEMBER')
    const res = await createCourseRoute(json({ title: 'A course' }))
    expect(res.status).toBe(403)
  })
})

describe('validation', () => {
  it('400s a malformed body with the field named', async () => {
    signIn()
    const res = await createCourseRoute(json({ title: 'x' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/title/)
  })

  it('400s a non-JSON body', async () => {
    signIn()
    const res = await createCourseRoute(new Request('http://localhost/x', { method: 'POST', body: 'nope' }))
    expect(res.status).toBe(400)
  })

  it('201s a valid create', async () => {
    signIn()
    p.coachCourse.create.mockResolvedValue({ id: COURSE, slug: 's', version: 1 })
    const res = await createCourseRoute(json({ title: 'Healing Together' }))
    expect(res.status).toBe(201)
    expect((await res.json()).course.id).toBe(COURSE)
  })

  it('maps a version conflict to 409', async () => {
    signIn()
    p.coachCourse.findUnique.mockResolvedValue({ id: COURSE, ownerUserId: 'u1', status: 'DRAFT', version: 2 })
    p.coachCourse.updateMany.mockResolvedValue({ count: 0 })
    const res = await patchCourse(new Request('http://localhost/x', { method: 'PATCH', body: JSON.stringify({ expectedVersion: 1, title: 'New title' }) }), {
      params: Promise.resolve({ courseId: COURSE }),
    })
    expect(res.status).toBe(409)
  })

  it('rejects an oversized or non-JSON import file', async () => {
    signIn()
    const big = new Request('http://localhost/x', { method: 'POST', body: 'x'.repeat(2 * 1024 * 1024 + 1) })
    expect((await importRoute(big)).status).toBe(413)
    const bad = new Request('http://localhost/x', { method: 'POST', body: '{not json' })
    expect((await importRoute(bad)).status).toBe(400)
  })
})

describe('errors do not leak', () => {
  it('turns an unexpected failure into a generic 500', async () => {
    signIn()
    p.coachCourse.findMany.mockRejectedValue(new Error('connection string postgres://secret@host'))
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await listCourses()
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(JSON.stringify(body)).not.toContain('secret')
    expect(spy.mock.calls.flat().join(' ')).not.toContain('secret')
    spy.mockRestore()
  })

  it('reports storage as unavailable when it is not configured', async () => {
    session.mockResolvedValue(null)
    p.mediaObject.findUnique.mockResolvedValue({ id: 'm', ownerUserId: 'o', purpose: 'course-image', scopeId: COURSE, status: 'READY', key: 'k' })
    p.coachCourse.findUnique.mockResolvedValue({ ownerUserId: 'o', status: 'PUBLISHED', visibility: 'PUBLIC', thumbnailMediaId: '66666666-6666-4666-8666-666666666666' })
    const saved = { ...process.env }
    delete process.env.OBJECT_STORE_BUCKET
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await mediaGet(new Request('http://localhost/x'), { params: Promise.resolve({ mediaId: '66666666-6666-4666-8666-666666666666' }) })
    expect(res.status).toBe(503)
    spy.mockRestore()
    process.env = saved
  })
})

describe('cron auth', () => {
  it('requires the exact bearer secret', async () => {
    const env = { CRON_SECRET: 'abc' } as unknown as NodeJS.ProcessEnv
    const req = (h?: string) => new Request('http://localhost/x', { method: 'POST', headers: h ? { authorization: h } : {} })
    expect(isCronAuthorized(req('Bearer abc'), env)).toBe(true)
    expect(isCronAuthorized(req('Bearer abcd'), env)).toBe(false)
    expect(isCronAuthorized(req(), env)).toBe(false)
    expect(isCronAuthorized(req('Bearer '), {} as NodeJS.ProcessEnv)).toBe(false)
    const saved = process.env.CRON_SECRET
    delete process.env.CRON_SECRET
    expect((await cronCleanup(req('Bearer anything'))).status).toBe(401)
    process.env.CRON_SECRET = saved
  })
})
