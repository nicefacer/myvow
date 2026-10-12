import { GroupOversightTable } from '@/components/oversight/GroupOversightTable'

/**
 * Group Oversight page body, shared by the coach, ambassador and admin
 * dashboards (Slice 25a) so all three render the same view inside their own
 * portal chrome. Callers do the role check (requireOversightUser) first.
 */
export function GroupOversightView() {
  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Group Oversight</h1>
        <p className="mt-1 text-slate-500">
          Activity counts for listed groups. Member identities and private posts are never shown
          here. If something looks wrong, flag the group and an administrator will review it.
        </p>
      </div>
      <GroupOversightTable />
    </div>
  )
}
