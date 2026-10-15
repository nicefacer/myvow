/**
 * Central multi-channel notifier.
 *
 * The in-app Notification row is the guaranteed delivery and is written
 * first. Email and web push are best-effort extras, each in its own
 * try/catch, resolved from the user's NotificationPreference for the category
 * (DEFAULT_PREFS when there is no row). notify() never throws into its caller.
 *
 * Privacy: the recipient email comes only from getIdentity (never a direct
 * User read), and logs/push payloads carry no identity or message body.
 */
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import { sendNotificationEmail } from '@/lib/email'
import {
  DEFAULT_PREFS,
  isValidSeverity,
  type NotificationCategory,
  type NotificationSeverity,
} from '@/lib/notifications/categories'
import { isPushConfigured, sendPush } from '@/lib/notifications/webpush'

export interface NotifyPayload {
  category: NotificationCategory
  title: string
  message: string
  link?: string | null
  /**
   * INFO by default. ACTION/URGENT make the notice an alert until it is read
   * (Slice 25b). Delivery channels are unaffected: preferences still decide
   * email and push.
   */
  severity?: NotificationSeverity
}

export interface NotifyInput extends NotifyPayload {
  userId: string
}

const CHUNK_SIZE = 50

export async function notify(input: NotifyInput): Promise<void> {
  const { userId, category, title, message, link } = input
  const severity: NotificationSeverity = isValidSeverity(input.severity) ? input.severity : 'INFO'

  // 1. In-app row: always, and first. If even this fails there is nothing to
  //    fall back on, but still never throw into the caller.
  try {
    await prisma.notification.create({
      data: { userId, type: category, category, severity, title, message, link: link ?? null },
    })
  } catch {
    console.warn(`[notify] in-app notification failed (category ${category})`)
    return
  }

  // 2. Preferences (defaults when no row).
  let prefs = DEFAULT_PREFS[category] ?? { email: false, push: false }
  try {
    const row = await prisma.notificationPreference.findUnique({
      where: { userId_category: { userId, category } },
      select: { email: true, push: true },
    })
    if (row) prefs = row
  } catch {
    console.warn(`[notify] preference lookup failed (category ${category}); using defaults`)
  }

  // 3. Email.
  if (prefs.email) {
    try {
      const identity = await getIdentity(userId)
      if (identity?.email) {
        await sendNotificationEmail({ to: identity.email, title, message, link })
      }
    } catch {
      console.warn(`[notify] email channel failed (category ${category})`)
    }
  }

  // 4. Push.
  if (prefs.push && isPushConfigured()) {
    try {
      const subs = await prisma.pushSubscription.findMany({
        where: { userId },
        select: { id: true, endpoint: true, p256dh: true, auth: true },
      })
      const payload = { title, message, url: link ?? undefined }
      for (const sub of subs) {
        try {
          const result = await sendPush(sub, payload)
          if (result.gone) {
            await prisma.pushSubscription.deleteMany({ where: { id: sub.id } })
          }
        } catch {
          console.warn(`[notify] push send failed (category ${category})`)
        }
      }
    } catch {
      console.warn(`[notify] push channel failed (category ${category})`)
    }
  }
}

/** Broadcast helper: chunked and best-effort; one user's failure never stops the rest. */
export async function notifyMany(userIds: string[], payload: NotifyPayload): Promise<void> {
  for (let i = 0; i < userIds.length; i += CHUNK_SIZE) {
    const chunk = userIds.slice(i, i + CHUNK_SIZE)
    await Promise.allSettled(chunk.map((userId) => notify({ ...payload, userId })))
  }
}
