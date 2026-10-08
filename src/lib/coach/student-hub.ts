/**
 * Per-coach student hub loader: summaries and link targets only, built from
 * existing records (no new model, no new per-coach data).
 *
 * The CALLER must already have passed `assertHasCoach(userId, handle)`; this
 * loader additionally scopes every query to the signed-in client's own rows,
 * so it never returns another client's data.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export type HubCourse = {
  courseId: string
  title: string
  subtitle: string | null
  thumbnailMediaId: string | null
}

export type HubAppointment = {
  id: string
  title: string
  startAt: Date
  endAt: Date
  meetingLink: string | null
  location: string | null
}

export type HubBooking = {
  id: string
  title: string
  startAt: Date
  endAt: Date
}

export type StudentHub = {
  /** Coach's User id, used to open the existing 1:1 conversation. */
  coachUserId: string
  /** Coach's counselor registry id (existing /counseling/consent entry), if any. */
  counselorId: string | null
  /** The client's ACTIVE/CLOSED counseling sessions with this coach. */
  sessionCount: number
  /** The client's ACTIVE enrolments in courses this coach owns. */
  courses: HubCourse[]
  /** The coach's community, and whether this client is an ACTIVE member. */
  forum: { id: string; name: string; isMember: boolean } | null
  /** This client's upcoming SCHEDULED appointments with this coach (read-only). */
  upcomingAppointments: HubAppointment[]
  /**
   * This client's PENDING booking requests to this coach, awaiting confirmation.
   * A CONFIRMED request becomes an appointment (see upcomingAppointments).
   */
  pendingBookings: HubBooking[]
}

export async function coachStudentHub(
  userId: string,
  coachProfileId: string
): Promise<StudentHub | null> {
  const [me, profile] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { subjectId: true } }),
    prisma.coachProfile.findUnique({
      where: { id: coachProfileId },
      select: { userId: true, counselorId: true },
    }),
  ])
  if (!me || !profile) return null

  const [enrolments, forum, sessionCount, appointments, pending] = await Promise.all([
    prisma.coachCourseEnrollment.findMany({
      where: { userId, status: 'ACTIVE', course: { ownerUserId: profile.userId } },
      select: {
        courseId: true,
        course: { select: { title: true, subtitle: true, thumbnailMediaId: true } },
      },
      orderBy: { enrolledAt: 'desc' },
    }),
    prisma.coachForum.findUnique({
      where: { profileId: coachProfileId },
      select: {
        id: true,
        name: true,
        members: { where: { userId, status: 'ACTIVE' }, select: { id: true } },
      },
    }),
    profile.counselorId
      ? prisma.counselingSession.count({
          where: {
            subjectId: me.subjectId,
            counselorId: profile.counselorId,
            status: { in: ['ACTIVE', 'CLOSED'] },
          },
        })
      : Promise.resolve(0),
    prisma.coachAppointment.findMany({
      where: {
        clientUserId: userId,
        coachUserId: profile.userId,
        status: 'SCHEDULED',
        endAt: { gte: new Date() },
      },
      orderBy: { startAt: 'asc' },
      take: 20,
      select: { id: true, title: true, startAt: true, endAt: true, meetingLink: true, location: true },
    }),
    prisma.bookingRequest.findMany({
      where: { clientUserId: userId, coachUserId: profile.userId, status: 'PENDING' },
      orderBy: { startAt: 'asc' },
      take: 20,
      select: { id: true, startAt: true, endAt: true, service: { select: { title: true } } },
    }),
  ])

  return {
    coachUserId: profile.userId,
    counselorId: profile.counselorId,
    sessionCount,
    courses: enrolments.map((e) => ({
      courseId: e.courseId,
      title: e.course.title,
      subtitle: e.course.subtitle,
      thumbnailMediaId: e.course.thumbnailMediaId,
    })),
    forum: forum ? { id: forum.id, name: forum.name, isMember: forum.members.length > 0 } : null,
    upcomingAppointments: appointments,
    pendingBookings: pending.map((b) => ({
      id: b.id,
      title: b.service.title,
      startAt: b.startAt,
      endAt: b.endAt,
    })),
  }
}
