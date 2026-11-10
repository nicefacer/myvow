'use client'

import { useEffect, useState } from 'react'
import { Label } from '@/components/ui/label'

export type GroupTag = { groupId: string | null; groupOnly: boolean }
type MyGroupOption = { id: string; name: string }

export const NO_GROUP_TAG: GroupTag = { groupId: null, groupOnly: false }

/**
 * Slice 15c-2: "Tag a group" selector + "Share with this group only" toggle
 * for the friend-post composer and the blog editor. Options are the CALLER's
 * own groups (GET /api/groups). Renders nothing when the user has no groups.
 * The group-only toggle is disabled until a group is chosen.
 */
export function GroupTagPicker({
  value,
  onChange,
  idPrefix = 'group-tag',
}: {
  value: GroupTag
  onChange: (next: GroupTag) => void
  idPrefix?: string
}) {
  const [groups, setGroups] = useState<MyGroupOption[]>([])

  useEffect(() => {
    let cancelled = false
    fetch('/api/groups')
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setGroups(Array.isArray(d?.groups) ? d.groups : [])
      })
      .catch(() => {
        if (!cancelled) setGroups([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (groups.length === 0) return null

  return (
    <div className="space-y-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-select`}>Tag a group</Label>
        <select
          id={`${idPrefix}-select`}
          value={value.groupId ?? ''}
          onChange={(e) => {
            const groupId = e.target.value || null
            onChange({ groupId, groupOnly: groupId ? value.groupOnly : false })
          }}
          className="w-full text-sm rounded-lg border border-slate-200 bg-white px-3 py-2"
        >
          <option value="">No group</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
      </div>
      <label className={`flex items-center gap-2 text-sm ${value.groupId ? 'text-slate-700' : 'text-slate-500'}`}>
        <input
          type="checkbox"
          checked={value.groupOnly}
          disabled={!value.groupId}
          onChange={(e) => onChange({ ...value, groupOnly: e.target.checked })}
        />
        Share with this group only
      </label>
    </div>
  )
}
