import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/**
 * The signed-in user's id, or null (callers answer 401). Resolved the same way
 * as /api/testimonials: session email -> user row.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export async function currentTestimonialUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  return user?.id ?? null
}
