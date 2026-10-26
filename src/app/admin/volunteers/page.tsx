'use client'

import { useState, useEffect, useCallback } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { DataTable } from '@/components/ui/data-table'
import { formatDate } from '@/lib/utils'
import { Megaphone, Search, ShieldBan, PauseCircle, Trash2, KeyRound, UserRoundSearch, ShieldCheck } from 'lucide-react'
import { useToast } from '@/components/ui/use-toast'
import { RevealMemberIdentity } from '@/components/identity/RevealMemberIdentity'
import { AssignedPages } from '@/components/admin/AssignedPages'

export default function AdminAmbassadorsPage() {
  const [users, setUsers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const { toast } = useToast()

  const fetchUsers = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams()
    params.set('isAmbassador', 'true')
    if (search) params.set('search', search)
    fetch(`/api/users?${params}`)
      .then(r => r.json())
      .then(data => setUsers(data.users ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [search])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  const handleAction = async (userId: string, action: string) => {
    if (!confirm(`Are you sure you want to ${action.toLowerCase()} this ambassador?`)) return;

    try {
      const res = await fetch('/api/admin/users/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, action })
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Action failed')

      if (action === 'RESET_PASSWORD') {
        toast({ 
          title: 'Password Reset', 
          description: `Temp Password: ${data.tempPassword}. Email sent successfully.` 
        })
      } else {
        toast({ title: 'Success', description: `Ambassador successfully ${action.toLowerCase()}ed.` })
      }
      
      fetchUsers()
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' })
    }
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2"><Megaphone className="h-6 w-6" /> Ambassadors</h1>
          <p className="text-gray-500 text-sm mt-1">Manage global ambassadors.</p>
        </div>
        <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => window.location.href='/admin/ambassadors-apply'}>
          Manage Applications
        </Button>
      </div>

      <div className="mb-4 relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <Input placeholder="Search ambassadors..." className="pl-10" value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      <Card>
        <CardContent className="pt-6">
          <DataTable
            columns={[
              // Name and email revealed on demand and recorded, never listed.
              { header: 'Identity', accessorKey: 'id', cell: (d: any) => <RevealMemberIdentity userId={d.id} surface="volunteers" /> },
              // DataTable passes a cell { row: { original } }, not the row itself, so the id is read
              // from there: the panel would otherwise ask the API about userId=undefined.
              { header: 'Assigned pages', accessorKey: 'assignedPages', cell: (d: any) => <AssignedPages userId={d.row.original.id} portal="VOLUNTEER" /> },
              { header: 'Joined', accessorKey: 'createdAt', cell: (d: any) => formatDate(d.createdAt) },
              { header: 'Actions', accessorKey: 'actions', cell: (d: any) => (
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => handleAction(d.id, 'BAN')} title="Ban">
                    <ShieldBan className="w-4 h-4 text-red-500" />
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleAction(d.id, 'SUSPEND')} title="Suspend">
                    <PauseCircle className="w-4 h-4 text-rose-400" />
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleAction(d.id, 'RESET_PASSWORD')} title="Reset Password">
                    <KeyRound className="w-4 h-4 text-blue-500" />
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => window.open(`/profile/${d.id}`, '_blank')} title="View Profile">
                    <UserRoundSearch className="w-4 h-4 text-plum-600" />
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => window.open(`http://ambassador.localhost:3000/dashboard?asTenant=${d.id}`, '_blank')} title="Audit Dashboard">
                    <ShieldCheck className="w-4 h-4 text-green-600" />
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => handleAction(d.id, 'DELETE')} title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ) }
            ]}
            data={users.filter(u => !u.deletedAt)}
            loading={loading}
          />
        </CardContent>
      </Card>
    </div>
  )
}
