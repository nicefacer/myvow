'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'

type AdminCircle = {
  id: string
  name: string
  description: string
  isPublished: boolean
  leader: { displayName: string | null } | null
  _count: { memberships: number }
}

/** Staff-only console for creating Prayer Circles. Creation is the vetting step. */
export function PrayerCircleAdmin() {
  const [circles, setCircles] = useState<AdminCircle[]>([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/prayer-circles')
      const data = await res.json()
      setCircles(data.circles ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      const res = await fetch('/api/admin/prayer-circles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Could not create that circle.')
        return
      }
      setName('')
      setDescription('')
      load()
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <Card>
        <CardContent className="p-6">
          <h2 className="font-semibold text-slate-900 mb-3">Create a Prayer Circle</h2>
          <form onSubmit={create} className="space-y-3">
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="space-y-1.5">
              <Label htmlFor="circle-name">Name</Label>
              <Input id="circle-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="circle-desc">Description</Label>
              <Textarea id="circle-desc" value={description} onChange={(e) => setDescription(e.target.value)} required rows={3} />
            </div>
            <Button type="submit" disabled={creating}>
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create & publish'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-plum-400" /></div>
      ) : (
        <div className="grid gap-3">
          {circles.map((c) => (
            <Card key={c.id}>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium text-slate-900">{c.name}</p>
                  <p className="text-xs text-slate-500">{c.leader?.displayName ?? 'MyVow team'} · {c.isPublished ? 'Published' : 'Unpublished'}</p>
                </div>
                <span className="flex items-center gap-1 text-xs text-slate-400">
                  <Users className="w-3.5 h-3.5" /> {c._count.memberships}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
