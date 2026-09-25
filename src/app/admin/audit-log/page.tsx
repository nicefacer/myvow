import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { format } from 'date-fns'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { requireUser } from '@/lib/session'
import { queryAuditLogs, type AuditQuery, type AuditAction } from '@/lib/audit-export'

export const metadata: Metadata = {
  title: 'Audit Log | Admin',
  description: 'The record of administrative actions, filterable and exportable.',
}

export const dynamic = 'force-dynamic'

const ALLOWED_ROLES: readonly string[] = ['ADMIN', 'SUPER_ADMIN']
const ACTIONS: AuditAction[] = ['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'EXPORT', 'VIEW']

/** How many rows the on-screen table shows; the CSV export is not capped to this. */
const PREVIEW_LIMIT = 200

type SearchParams = Record<string, string | string[] | undefined>

function one(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v
  return s && s.trim() ? s.trim() : undefined
}

/** Turns the page's search params into a validated query for both the table and the export link. */
function toQuery(sp: SearchParams): { query: AuditQuery; qs: string } {
  const entity = one(sp.entity)
  const actionRaw = one(sp.action)
  const action = ACTIONS.includes(actionRaw as AuditAction) ? (actionRaw as AuditAction) : undefined
  const userEmail = one(sp.userEmail)
  const fromRaw = one(sp.from)
  const toRaw = one(sp.to)
  const from = fromRaw ? new Date(fromRaw) : undefined
  const to = toRaw ? new Date(toRaw) : undefined

  const query: AuditQuery = {
    entity,
    action,
    userEmail,
    from: from && !Number.isNaN(from.getTime()) ? from : undefined,
    to: to && !Number.isNaN(to.getTime()) ? to : undefined,
  }

  const params = new URLSearchParams()
  if (entity) params.set('entity', entity)
  if (action) params.set('action', action)
  if (userEmail) params.set('userEmail', userEmail)
  if (fromRaw) params.set('from', fromRaw)
  if (toRaw) params.set('to', toRaw)
  return { query, qs: params.toString() }
}

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const user = await requireUser('/auth/d/login')
  if (!ALLOWED_ROLES.includes(user.role)) redirect('/unauthorized')

  const sp = await searchParams
  const { query, qs } = toQuery(sp)
  const rows = await queryAuditLogs({ ...query, limit: PREVIEW_LIMIT })
  const exportHref = `/api/admin/audit-log/export${qs ? `?${qs}` : ''}`

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Audit Log</h1>
        <p className="mt-1 text-slate-500">
          The record of administrative actions. Filter it, then export the filtered set as CSV for
          a compliance review. Exporting is itself recorded here.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Filter</CardTitle>
          <CardDescription>Leave a field blank to ignore it. Dates are inclusive.</CardDescription>
        </CardHeader>
        <CardContent>
          <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm">
              <span className="block text-slate-600">Entity</span>
              <input
                name="entity"
                defaultValue={query.entity ?? ''}
                placeholder="e.g. ClinicalExtension"
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
              />
            </label>
            <label className="text-sm">
              <span className="block text-slate-600">Action</span>
              <select
                name="action"
                defaultValue={query.action ?? ''}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              >
                <option value="">Any</option>
                {ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="block text-slate-600">Actor email</span>
              <input
                name="userEmail"
                type="email"
                defaultValue={query.userEmail ?? ''}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
              />
            </label>
            <label className="text-sm">
              <span className="block text-slate-600">From</span>
              <input
                name="from"
                type="date"
                defaultValue={one(sp.from) ?? ''}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
              />
            </label>
            <label className="text-sm">
              <span className="block text-slate-600">To</span>
              <input
                name="to"
                type="date"
                defaultValue={one(sp.to) ?? ''}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
              />
            </label>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="rounded-md bg-plum-800 px-4 py-2 text-sm font-medium text-white hover:bg-plum-900"
              >
                Apply
              </button>
              <a
                href={exportHref}
                className="rounded-md border border-plum-800 px-4 py-2 text-sm font-medium text-plum-800 hover:bg-slate-50"
              >
                Export CSV
              </a>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Entries</CardTitle>
          <CardDescription>
            {rows.length === 0
              ? 'No entries match this filter.'
              : `Newest ${rows.length}${rows.length === PREVIEW_LIMIT ? ` (showing the first ${PREVIEW_LIMIT}; export for the full set)` : ''}.`}
          </CardDescription>
        </CardHeader>
        {rows.length > 0 && (
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">When</th>
                    <th className="px-3 py-2 font-medium">Action</th>
                    <th className="px-3 py-2 font-medium">Entity</th>
                    <th className="px-3 py-2 font-medium">Entity id</th>
                    <th className="px-3 py-2 font-medium">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {format(r.createdAt, 'yyyy-MM-dd HH:mm:ss')}
                      </td>
                      <td className="px-3 py-2">{r.action}</td>
                      <td className="px-3 py-2">{r.entity}</td>
                      <td className="px-3 py-2 font-mono text-xs">{r.entityId ?? ''}</td>
                      <td className="px-3 py-2">{r.userEmail ?? r.userId ?? 'system'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  )
}
