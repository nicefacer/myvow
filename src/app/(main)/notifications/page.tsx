import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notificationsHref } from '@/lib/notifications/links'

export const dynamic = 'force-dynamic'

/**
 * Legacy address. Notifications are read inside each role's own dashboard
 * (Slice 25b); this forwards old links and emails there. Signed-out visitors
 * go to sign in and come back here, which then forwards them on.
 */
export default async function NotificationsRedirect() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) redirect('/auth/c/login?callbackUrl=%2Fnotifications')
  const user = await prisma.user.findUnique({ where: { email }, select: { role: true } })
  redirect(notificationsHref(user?.role))
}
