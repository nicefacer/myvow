'use client'

// Access: the layout.tsx beside this file holds this page's access check (requireAdminPage);
// moving or converting this page moves it out from under that check.

import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { DataTable } from '@/components/ui/data-table'
import { formatDate } from '@/lib/utils'
import { Users, UserPlus, Search, FileText, AlertCircle } from 'lucide-react'
import Link from 'next/link'

export default function BeneficiaryManagementPage() {
  const { data: session } = useSession()
  const [beneficiaries, setBeneficiaries] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [total, setTotal] = useState(0)

  useEffect(() => {
    const params = new URLSearchParams()
    if (search) params.set('search', search)
    fetch(`/api/beneficiaries?${params}`)
      .then(r => r.json())
      .then(data => { setBeneficiaries(data.beneficiaries ?? []); setTotal(data.total ?? 0) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [search])

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Card className="text-center"><CardContent className="py-12"><p>Please sign in to access beneficiary management.</p><Link href="/auth/c/login"><Button className="mt-4">Sign In</Button></Link></CardContent></Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <section className="bg-gradient-to-r from-blue-700 to-plum-900 text-white py-12">
        <div className="container mx-auto px-4">
          <h1 className="text-3xl font-bold font-serif">Beneficiary Management</h1>
          <p className="text-blue-200 mt-2">Track and manage program beneficiaries and services</p>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8">
        {/* Stats */}
        <div className="grid sm:grid-cols-4 gap-4 mb-8">
          <Card><CardContent className="flex items-center gap-4 pt-6"><Users className="h-8 w-8 text-blue-600" /><div><p className="text-sm text-gray-500">Total Beneficiaries</p><p className="text-2xl font-bold">{total}</p></div></CardContent></Card>
          <Card><CardContent className="flex items-center gap-4 pt-6"><Users className="h-8 w-8 text-green-600" /><div><p className="text-sm text-gray-500">Active</p><p className="text-2xl font-bold">{beneficiaries.filter(b => b.status === 'ACTIVE').length}</p></div></CardContent></Card>
          <Card><CardContent className="flex items-center gap-4 pt-6"><FileText className="h-8 w-8 text-plum-800" /><div><p className="text-sm text-gray-500">Case Notes</p><p className="text-2xl font-bold">{beneficiaries.reduce((s: number, b: any) => s + (b._count?.caseNotes ?? 0), 0)}</p></div></CardContent></Card>
          <Card><CardContent className="flex items-center gap-4 pt-6"><AlertCircle className="h-8 w-8 text-purple-600" /><div><p className="text-sm text-gray-500">Services Provided</p><p className="text-2xl font-bold">{beneficiaries.reduce((s: number, b: any) => s + (b._count?.services ?? 0), 0)}</p></div></CardContent></Card>
        </div>

        {/* Search & Actions */}
        <div className="flex gap-4 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
            <Input aria-label="Search beneficiaries" placeholder="Search by code or notes..." className="pl-10" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Button className="gap-2"><UserPlus className="h-4 w-4" />Add Beneficiary</Button>
        </div>

        <Card>
          <CardContent className="pt-6">
            <DataTable
              columns={[
                { header: 'Code', accessorKey: 'beneficiaryCode' },
                { header: 'Name', accessorKey: 'user', cell: (d: any) => `${d.user?.firstName ?? ''} ${d.user?.lastName ?? ''}`.trim() || 'N/A' },
                { header: 'Program', accessorKey: 'program', cell: (d: any) => d.program?.title ?? 'N/A' },
                { header: 'Status', accessorKey: 'status', cell: (d: any) => <Badge variant={d.status === 'ACTIVE' ? 'success' : 'outline'}>{d.status ?? 'ACTIVE'}</Badge> },
                { header: 'Enrolled', accessorKey: 'enrollmentDate', cell: (d: any) => formatDate(d.enrollmentDate) },
                { header: 'Services', accessorKey: '_count', cell: (d: any) => d._count?.services ?? 0 },
                { header: 'Notes', accessorKey: '_countNotes', cell: (d: any) => d._count?.caseNotes ?? 0 },
              ]}
              data={beneficiaries}
              loading={loading}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
