import Link from 'next/link'
import { GroupOversightTable } from '@/components/oversight/GroupOversightTable'

/**
 * Group oversight, for mounting inside a dashboard.
 *
 * The heading and blurb used to live in the standalone /oversight/groups page,
 * which is why that page existed at all: one page outside four layouts was the
 * cheap answer to "four roles, one table". The cost was that a coach clicking
 * a sidebar item watched her sidebar disappear.
 *
 * So the chrome moves here and each dashboard mounts it in its own layout.
 * `GroupOversightTable` is untouched -- it already encapsulates the whole
 * feature, including the fail-closed access check behind its API.
 */
export function GroupOversightPanel({
  /** Where an admin goes to act on a flag. Admins only; nobody else can. */
  moderationHref,
}: {
  moderationHref?: string
}) {
  return (
    <div>
      <h1 className="mb-1 text-2xl font-bold text-mv-plum">Group Oversight</h1>
      <p className="mb-6 max-w-3xl text-slate-500">
        Activity counts for listed groups. Member identities and private posts are never shown
        here. If something looks wrong, flag the group and an administrator will review it.
        {moderationHref ? (
          <>
            {' '}
            Flagged groups land in{' '}
            <Link href={moderationHref} className="underline hover:text-mv-plum">
              Community Moderation
            </Link>
            .
          </>
        ) : null}
      </p>
      <GroupOversightTable />
    </div>
  )
}
