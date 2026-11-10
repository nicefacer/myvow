import Link from 'next/link'
import { ArrowLeft, ArrowRight, CalendarCheck, GraduationCap, MessageSquare, Users } from 'lucide-react'
import type { CoachRef } from '@/lib/coach/my-coaches'
import type { StudentHub } from '@/lib/coach/student-hub'
import { MessageCoachPanel } from '@/components/coach/MessageCoachPanel'
import { safeHttpUrl } from '@/components/coach/schedule/types'
import { formatDateTime, formatTime } from '@/lib/coach/schedule-tz'

const BASE = '/client/dashboard'

/**
 * The per-coach student dashboard: a hub of LINKS and summaries into surfaces
 * that already exist (counseling entry, the student course player, the coach's
 * forum, the 1:1 conversation). It owns no per-coach data of its own.
 */
export function CoachStudentHub({
  coach,
  hub,
  currentUserId,
}: {
  coach: CoachRef
  hub: StudentHub
  currentUserId: string
}) {
  const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'
  return (
    <div className="max-w-3xl space-y-6">
      <Link
        href={`${BASE}/my-coaches`}
        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft className="h-4 w-4" /> All my coaches
      </Link>
      <div className="flex items-center gap-4">
        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full bg-mv-mist">
          {coach.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coach.avatar} alt="" className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div>
          <h1 className="font-serif text-2xl text-slate-900">{coach.displayName}</h1>
          <p className="text-sm text-slate-500">Your coaching dashboard</p>
        </div>
      </div>

      <section className={card} aria-labelledby="hub-sessions">
        <h2 id="hub-sessions" className="flex items-center gap-2 font-bold text-slate-900">
          <CalendarCheck className="h-5 w-5 text-mv-plum" /> Sessions
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {hub.sessionCount > 0
            ? `You have ${hub.sessionCount} session${hub.sessionCount === 1 ? '' : 's'} with ${coach.displayName}.`
            : `Book or continue a session with ${coach.displayName}.`}
        </p>
        {hub.counselorId ? (
          <Link
            href={`/counseling/consent/${hub.counselorId}`}
            className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-mv-plum"
          >
            Open sessions <ArrowRight className="h-4 w-4" />
          </Link>
        ) : (
          <p className="mt-3 text-sm text-slate-500">Sessions are not set up for this coach yet.</p>
        )}
      </section>

      <section className={card} aria-labelledby="hub-appointments">
        <h2 id="hub-appointments" className="flex items-center gap-2 font-bold text-slate-900">
          <CalendarCheck className="h-5 w-5 text-mv-plum" /> Upcoming appointments
        </h2>
        {hub.upcomingAppointments.length === 0 ? (
          <p className="mt-1 text-sm text-slate-600">No upcoming appointments.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {hub.upcomingAppointments.map((a) => {
              const link = safeHttpUrl(a.meetingLink)
              return (
                <li key={a.id} className="py-2 text-sm">
                  <div className="font-medium text-slate-900">{a.title}</div>
                  <div className="text-slate-600">
                    {formatDateTime(new Date(a.startAt), 'UTC')} - {formatTime(new Date(a.endAt), 'UTC')} UTC
                  </div>
                  {link ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all text-indigo-600 hover:underline"
                    >
                      {link}
                    </a>
                  ) : a.meetingLink ? (
                    <span className="break-all text-slate-500">{a.meetingLink}</span>
                  ) : null}
                  {a.location ? <div className="text-slate-500">{a.location}</div> : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {(hub.pendingBookings ?? []).length > 0 ? (
        <section className={card} aria-labelledby="hub-pending">
          <h2 id="hub-pending" className="flex items-center gap-2 font-bold text-slate-900">
            <CalendarCheck className="h-5 w-5 text-mv-plum" /> Pending confirmation
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {coach.displayName} will confirm these requests before they become appointments.
          </p>
          <ul className="mt-3 divide-y divide-slate-100">
            {hub.pendingBookings.map((b) => (
              <li key={b.id} className="py-2 text-sm">
                <div className="font-medium text-slate-900">{b.title}</div>
                <div className="text-slate-600">
                  {formatDateTime(new Date(b.startAt), 'UTC')} - {formatTime(new Date(b.endAt), 'UTC')} UTC
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={card} aria-labelledby="hub-courses">
        <h2 id="hub-courses" className="flex items-center gap-2 font-bold text-slate-900">
          <GraduationCap className="h-5 w-5 text-mv-plum" /> Courses
        </h2>
        {hub.courses.length === 0 ? (
          <p className="mt-1 text-sm text-slate-600">
            You are not enrolled in any of {coach.displayName}&apos;s courses.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {hub.courses.map((c) => (
              <li key={c.courseId}>
                <Link
                  href={`${BASE}/courses/${c.courseId}`}
                  className="flex items-center justify-between gap-3 py-2 text-sm hover:text-mv-plum"
                >
                  <span className="font-medium text-slate-900">{c.title}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-500" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="hub-forum">
        <h2 id="hub-forum" className="flex items-center gap-2 font-bold text-slate-900">
          <Users className="h-5 w-5 text-mv-plum" /> Community
        </h2>
        {hub.forum && hub.forum.isMember ? (
          <>
            <p className="mt-1 text-sm text-slate-600">{hub.forum.name}</p>
            <Link
              href={`${BASE}/coach-forums/${hub.forum.id}`}
              className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-mv-plum"
            >
              Open the forum <ArrowRight className="h-4 w-4" />
            </Link>
          </>
        ) : (
          <p className="mt-1 text-sm text-slate-600">
            {coach.displayName}&apos;s private community is invite-only. When they add you, it will
            appear here.
          </p>
        )}
      </section>

      <section className={card} aria-labelledby="hub-message">
        <h2 id="hub-message" className="flex items-center gap-2 font-bold text-slate-900">
          <MessageSquare className="h-5 w-5 text-mv-plum" /> Message
        </h2>
        <div className="mt-3">
          <MessageCoachPanel
            coachUserId={hub.coachUserId}
            coachName={coach.displayName}
            currentUserId={currentUserId}
          />
        </div>
      </section>
    </div>
  )
}
