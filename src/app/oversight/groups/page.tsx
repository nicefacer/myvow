import { notFound, redirect } from 'next/navigation'
import { requireOversightUser } from '@/lib/groups/oversight'
import { oversightHrefFor } from '@/lib/groups/oversight-routes'

/**
 * The old standalone group-oversight page, now a redirect.
 *
 * It lived outside every dashboard because four roles share one table, and a
 * page outside four layouts was the cheap answer. The cost was paid by the
 * person using it: a coach clicked a sidebar item and watched her sidebar
 * disappear, which reads as a bug and sends her looking for the page that
 * broke.
 *
 * So each dashboard now mounts the table in its own layout, and this route
 * sends each role to its own -- which keeps every bookmark and every link in
 * the wild working rather than 404ing them.
 *
 * Fail-closed before redirecting: an ineligible visitor gets a 404 here rather
 * than being bounced to a dashboard they also cannot see. A redirect that
 * reveals which dashboard you were sorted into is a disclosure of its own.
 */
export default async function OversightGroupsRedirect() {
  const user = await requireOversightUser()
  if (!user) notFound()

  // A total map over OVERSIGHT_ROLES, so a role added to that list without a
  // destination is a compile error rather than a silent 404 here.
  const href = oversightHrefFor(user.role)
  if (!href) notFound()
  redirect(href)
}
