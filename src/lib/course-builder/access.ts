/**
 * The signed-in course actor. Permission rules live in ./permissions (pure);
 * this module adds the session lookup and re-exports them.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import type { CourseActor } from './permissions'

export { canAuthorCourses, canEditCourse, isCourseModerator, type CourseActor } from './permissions'

/** The signed-in, active user, or null. */
export async function currentCourseActor(): Promise<CourseActor | null> {
  const session = await getServerSession(authOptions)
  const id = (session?.user as { id?: unknown } | undefined)?.id
  if (typeof id !== 'string' || !id) return null
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true, isActive: true, status: true, deletedAt: true },
  })
  if (!user || !user.isActive || user.status !== 'ACTIVE' || user.deletedAt) return null
  return { userId: user.id, role: user.role }
}
