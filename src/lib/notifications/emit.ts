/**
 * Role-aware notification producers (Slice 25b).
 *
 * notify() delivers one prepared notice to one person. Most events, though,
 * have to be phrased and linked per recipient: a booking request sends a coach
 * to My Schedule and the client to My Coaches, and admin-queue events go to
 * whoever currently holds an admin role. These helpers resolve recipients and
 * roles once, build each notice with the pure link table in ./links.ts, and
 * hand off to notify().
 *
 * Every export here is best-effort and NEVER throws into its caller: the event
 * that triggered the notice (a payment, a booking, a post) has already
 * happened, and failing it because a notice could not be written would be
 * worse than a missing notice. Failures are logged without identities.
 */
import { prisma } from '@/lib/prisma'
import { notify, type NotifyPayload } from '@/lib/notifications/notify'
import { dashboardLink, type LinkArea } from '@/lib/notifications/links'

export type RoleAwarePayload = Omit<NotifyPayload, 'link'> & {
  /** Resolved per recipient role through dashboardLink(). */
  area?: LinkArea
  /** An explicit link wins over `area` (e.g. a public storefront URL). */
  link?: string | null
}

const STAFF_QUEUE_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN'] as const
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'] as const

/** Never deliver a notice back to the person whose action caused it. */
function without(ids: readonly string[], exclude?: string | null): string[] {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  return exclude ? unique.filter((id) => id !== exclude) : unique
}

/**
 * Deliver one event to several people, linking each into their own dashboard.
 * `exclude` drops the actor.
 */
export async function notifyUsers(
  userIds: readonly string[],
  payload: RoleAwarePayload,
  opts: { exclude?: string | null } = {}
): Promise<void> {
  try {
    const ids = without(userIds, opts.exclude)
    if (ids.length === 0) return
    const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, role: true } })
    const { area, link, ...rest } = payload
    await Promise.allSettled(
      rows.map((u) =>
        notify({
          ...rest,
          userId: u.id,
          link: link !== undefined ? link : area ? dashboardLink(u.role, area) : null,
        })
      )
    )
  } catch {
    console.warn(`[notify-emit] delivery failed (category ${payload.category})`)
  }
}

export async function notifyUser(userId: string | null | undefined, payload: RoleAwarePayload): Promise<void> {
  if (!userId) return
  await notifyUsers([userId], payload)
}

/**
 * Work that lands in an admin queue. `staff: true` includes STAFF for queues
 * staff are meant to work (promotion and content review); otherwise only
 * ADMIN/SUPER_ADMIN, matching who can open the /admin tree.
 */
export type AdminQueuePayload = Omit<RoleAwarePayload, 'category'> & {
  category?: RoleAwarePayload['category']
}

export async function notifyAdmins(
  payload: AdminQueuePayload,
  opts: { staff?: boolean; exclude?: string | null } = {}
): Promise<void> {
  try {
    const roles = opts.staff ? [...STAFF_QUEUE_ROLES] : [...ADMIN_ROLES]
    const admins = await prisma.user.findMany({
      where: { role: { in: roles } },
      select: { id: true },
    })
    await notifyUsers(
      admins.map((a) => a.id),
      { ...payload, category: payload.category ?? 'admin' },
      { exclude: opts.exclude }
    )
  } catch {
    console.warn('[notify-emit] admin queue notice failed')
  }
}

/** The coach (User id) who owns a CoachProfile, or null. */
export async function coachUserIdForProfile(profileId: string): Promise<string | null> {
  try {
    const p = await prisma.coachProfile.findUnique({ where: { id: profileId }, select: { userId: true } })
    return p?.userId ?? null
  } catch {
    return null
  }
}

/**
 * A new direct message. Coalesced: a recipient who already has an UNREAD chat
 * notice for this conversation is not sent another, so a burst of messages is
 * one alert rather than one per line. Group conversations are skipped; groups
 * have their own notices (src/lib/groups/social.ts). Never includes the body.
 */
export async function notifyDirectMessage(conversationId: string, senderId: string): Promise<void> {
  try {
    const convo = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { groupId: true, participants: { select: { userId: true } } },
    })
    if (!convo || convo.groupId !== null) return
    const recipients = without(
      convo.participants.map((p) => p.userId),
      senderId
    )
    if (recipients.length === 0) return

    const marker = `conversation=${conversationId}`
    const pending = await prisma.notification.findMany({
      where: {
        userId: { in: recipients },
        category: 'chat',
        isRead: false,
        link: { contains: marker },
      },
      select: { userId: true },
    })
    const already = new Set(pending.map((p) => p.userId))
    const fresh = recipients.filter((id) => !already.has(id))
    if (fresh.length === 0) return

    const rows = await prisma.user.findMany({ where: { id: { in: fresh } }, select: { id: true, role: true } })
    await Promise.allSettled(
      rows.map((u) =>
        notify({
          userId: u.id,
          category: 'chat',
          title: 'New message',
          message: 'You have a new message waiting.',
          link: `${dashboardLink(u.role, 'messages')}?${marker}`,
        })
      )
    )
  } catch {
    console.warn('[notify-emit] direct message notice failed')
  }
}
