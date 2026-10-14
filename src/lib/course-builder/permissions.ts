/**
 * Who may author and edit coach courses.
 *
 * The role is read from the database on every request rather than trusted
 * from the JWT: a coach who is suspended or demoted must lose write access
 * immediately, not when their token next refreshes.
 *
 *   - Authoring (create a course): COACH, ADMIN, SUPER_ADMIN.
 *   - Editing a course: its owner, or ADMIN / SUPER_ADMIN (moderation). STAFF
 *     reach the coach portal for support work but cannot edit someone else's
 *     course.
 *   - A suspended or inactive account can do neither.
 *
 * Pure (no session, no database) so money and webhook code can import it
 * without pulling in next-auth.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Role } from '@prisma/client'

export type CourseActor = { userId: string; role: Role }

const AUTHOR_ROLES: ReadonlySet<Role> = new Set<Role>(['COACH', 'ADMIN', 'SUPER_ADMIN'])
const MODERATOR_ROLES: ReadonlySet<Role> = new Set<Role>(['ADMIN', 'SUPER_ADMIN'])

export function canAuthorCourses(role: Role): boolean {
  return AUTHOR_ROLES.has(role)
}

export function isCourseModerator(role: Role): boolean {
  return MODERATOR_ROLES.has(role)
}

export function canEditCourse(actor: CourseActor, course: { ownerUserId: string }): boolean {
  if (isCourseModerator(actor.role)) return true
  return canAuthorCourses(actor.role) && course.ownerUserId === actor.userId
}

