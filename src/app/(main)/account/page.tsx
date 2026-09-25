import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/session'

export const dynamic = 'force-dynamic'

/**
 * The account area now lives inside each role's dashboard, so profile,
 * subscription, orders, events, security and data controls sit beside the rest
 * of that portal instead of on a separate main-site page. This route stays as a
 * stable entry point (the header "My Account" link, old bookmarks, the shop
 * confirmation "View Orders" link) and forwards each person to their own
 * dashboard settings.
 */
const SETTINGS_BY_ROLE: Record<string, string> = {
  SUPER_ADMIN: '/admin/settings',
  ADMIN: '/admin/settings',
  STAFF: '/staff/dashboard/settings',
  COACH: '/coach/provider-dashboard/settings',
  VOLUNTEER: '/ambassador/dashboard/settings',
  MEMBER: '/client/dashboard/settings',
}

export default async function AccountPage() {
  const user = await requireUser('/auth/c/login')
  redirect(SETTINGS_BY_ROLE[user.role] ?? '/client/dashboard/settings')
}
