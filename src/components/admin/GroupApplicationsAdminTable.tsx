'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, CheckCircle, XCircle } from 'lucide-react'
import { TableScroll } from '@/components/ui/table-scroll'

type Application = {
  id: string
  groupName: string
  description: string
  state: string
  zip: string
  mode: 'ONLINE' | 'OFFLINE' | 'BOTH'
  meetingSchedule: string
  attestedMemberCount: number
  programActivities: string[]
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  reviewNote: string | null
  createdAt: string
  applicant: { id: string; firstName: string | null; lastName: string | null; email: string }
}

function applicantLabel(applicant: Application['applicant']) {
  const name = [applicant.firstName, applicant.lastName].filter(Boolean).join(' ')
  return name || applicant.email
}

function statusClass(status: Application['status']) {
  if (status === 'APPROVED') return 'text-emerald-700 font-semibold'
  if (status === 'REJECTED') return 'text-red-600 font-semibold'
  return 'text-amber-600 font-semibold'
}

/**
 * Admin console for group leader applications (Slice 15a / Task 3).
 * Lists every application (newest first) from GET
 * /api/admin/group-applications and approves/rejects via
 * PATCH /api/admin/group-applications/[id].
 */
export function GroupApplicationsAdminTable() {
  const [applications, setApplications] = useState<Application[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [noteValue, setNoteValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/group-applications')
    const data = await res.json()
    setApplications(data.applications ?? [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function patchApplication(id: string, patch: { action: 'approve' | 'reject'; note?: string }) {
    setBusyId(id)
    setError(null)
    try {
      const res = await fetch(`/api/admin/group-applications/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'Update failed')
        return
      }
      await load()
    } finally {
      setBusyId(null)
    }
  }

  function startReject(id: string) {
    setRejectingId(id)
    setNoteValue('')
  }

  async function submitReject(id: string) {
    const note = noteValue.trim()
    setRejectingId(null)
    await patchApplication(id, { action: 'reject', note: note || undefined })
  }

  if (applications === null) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      {applications.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No group applications yet.
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <TableScroll label="Table"><table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Group</th>
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Meeting</th>
                <th className="px-4 py-3">Members</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {applications.map((app) => {
                const busy = busyId === app.id
                return (
                  <tr key={app.id}>
                    <td className="px-4 py-3 align-top">
                      <span className="font-semibold text-mv-plum">{app.groupName}</span>
                      <p className="text-xs text-slate-500 mt-0.5">{app.description}</p>
                    </td>
                    <td className="px-4 py-3 align-top text-slate-700">{applicantLabel(app.applicant)}</td>
                    <td className="px-4 py-3 align-top text-slate-700">
                      {app.state} {app.zip} &middot; {app.mode}
                    </td>
                    <td className="px-4 py-3 align-top text-slate-700">{app.meetingSchedule}</td>
                    <td className="px-4 py-3 align-top text-slate-700">{app.attestedMemberCount}</td>
                    <td className="px-4 py-3 align-top">
                      <span className={statusClass(app.status)}>{app.status}</span>
                      {app.reviewNote && <p className="text-xs text-slate-500 mt-0.5">{app.reviewNote}</p>}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {app.status === 'PENDING' ? (
                        rejectingId === app.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              aria-label={`Rejection note for ${app.groupName}`}
                              placeholder="Reason (optional)"
                              value={noteValue}
                              onChange={(e) => setNoteValue(e.target.value)}
                              className="rounded-lg border border-slate-300 px-2 py-1 text-sm w-40"
                            />
                            <button
                              type="button"
                              onClick={() => submitReject(app.id)}
                              disabled={busy}
                              className="text-xs font-semibold text-red-700 hover:underline disabled:opacity-50"
                            >
                              Confirm reject
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              title="Approve"
                              onClick={() => patchApplication(app.id, { action: 'approve' })}
                              disabled={busy}
                              className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                              Approve
                            </button>
                            <button
                              type="button"
                              title="Reject"
                              onClick={() => startReject(app.id)}
                              disabled={busy}
                              className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </div>
                        )
                      ) : (
                        <span className="text-xs text-slate-500">Reviewed</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table></TableScroll>
        </div>
      )}
    </div>
  )
}
