import type { Metadata } from 'next'
import { US_STATES, ONLINE_STATE } from '@/lib/groups/us-states'
import {
  GROUP_MODE_LABEL,
  PROGRAM_ACTIVITY_LABEL,
  type GroupApplicationMode,
  type ProgramActivity,
} from '@/lib/groups/constants'
import { listDirectoryGroups, parseDirectoryState } from '@/lib/groups/directory'
import { companyUrl } from '@/lib/company'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/groups/directory') },
  title: 'Group Directory | MyVow',
  description: 'Find a MyVow covenant marriage group near you, or an online group.',
}

interface PageProps {
  searchParams?: Promise<{ state?: string | string[] }>
}

function stateName(code: string | null): string | undefined {
  if (!code) return undefined
  return code === ONLINE_STATE ? 'Online' : US_STATES.find((s) => s.code === code)?.name ?? code
}

export default async function GroupDirectoryPage({ searchParams }: PageProps) {
  const sp = (await searchParams) ?? {}
  const rawState = Array.isArray(sp.state) ? sp.state[0] : sp.state
  const state = parseDirectoryState(rawState)
  // A database outage should not take a public page down with an error
  // overlay: say the directory is unavailable and let the visitor retry.
  let groups: Awaited<ReturnType<typeof listDirectoryGroups>> = []
  let unavailable = false
  try {
    groups = await listDirectoryGroups(state)
  } catch (err) {
    console.error('[groups/directory] query failed', err)
    unavailable = true
  }
  const selectedLabel = stateName(state)

  return (
    <div className="container px-4 py-12 max-w-4xl">
      <h1 className="font-serif text-3xl font-bold text-mv-plum">Group Directory</h1>
      <p className="text-slate-600 mt-2">
        Find a MyVow group near you or one that meets online. This directory is for discovery only. Groups are
        private, so to join one you need an invite code from the group&apos;s leader.
      </p>

      {/* Plain GET form: works with no client JS and keeps the page a server component. */}
      <form method="get" action="/groups/directory" className="mt-6 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="dir-state" className="block text-sm font-medium text-slate-700 mb-1">
            State
          </label>
          <select
            id="dir-state"
            name="state"
            defaultValue={state ?? ''}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All states</option>
            <option value={ONLINE_STATE}>Online</option>
            {US_STATES.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="rounded-md bg-mv-plum px-4 py-2 text-sm font-semibold text-white">
          Show groups
        </button>
      </form>

      <p className={unavailable ? 'hidden' : 'mt-6 text-sm text-slate-500'}>
        {groups.length} {groups.length === 1 ? 'group' : 'groups'}
        {selectedLabel ? ` in ${selectedLabel}` : ''}
      </p>

      {unavailable ? (
        <p className="mt-4 text-slate-600">
          The group directory is temporarily unavailable. Please try again in a few minutes.
        </p>
      ) : groups.length === 0 ? (
        <p className="mt-4 text-slate-600">No groups are listed here yet. Check back soon.</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {groups.map((g) => (
            <li key={g.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-900">{g.name}</h2>
                <span className="text-sm text-slate-500">
                  {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}
                </span>
              </div>
              {g.description && <p className="mt-2 text-sm text-slate-700">{g.description}</p>}
              <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {g.state && (
                  <div>
                    <dt className="inline font-medium text-slate-600">Location: </dt>
                    <dd className="inline text-slate-700">
                      {stateName(g.state)}
                      {g.state !== ONLINE_STATE && g.zip ? ` ${g.zip}` : ''}
                    </dd>
                  </div>
                )}
                {g.mode && (
                  <div>
                    <dt className="inline font-medium text-slate-600">Format: </dt>
                    <dd className="inline text-slate-700">
                      {GROUP_MODE_LABEL[g.mode as GroupApplicationMode] ?? g.mode}
                    </dd>
                  </div>
                )}
                {g.meetingSchedule && (
                  <div>
                    <dt className="inline font-medium text-slate-600">Meets: </dt>
                    <dd className="inline text-slate-700">{g.meetingSchedule}</dd>
                  </div>
                )}
                {g.contactInfo && (
                  <div>
                    <dt className="inline font-medium text-slate-600">Contact: </dt>
                    <dd className="inline text-slate-700">{g.contactInfo}</dd>
                  </div>
                )}
              </dl>
              {g.programActivities.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {g.programActivities.map((a) => (
                    <li key={a} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">
                      {PROGRAM_ACTIVITY_LABEL[a as ProgramActivity] ?? a}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
