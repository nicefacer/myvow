'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { DataTable } from '@/components/ui/data-table'
import { formatCurrency, formatDate } from '@/lib/utils'
import { DollarSign, Play, Calendar } from 'lucide-react'
import { useStaff } from '@/hooks/use-staff'
import { RevealMemberIdentity } from '@/components/identity/RevealMemberIdentity'

export default function AdminPayrollPage() {
  const { staff, loading: staffLoading } = useStaff()
  const [records, setRecords] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/payroll')
      .then(r => r.json())
      .then(data => setRecords(data.records ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const STATUS_COLORS: Record<string, string> = {
    APPROVED: 'success', PENDING: 'warning', PAID: 'success', REJECTED: 'destructive',
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2"><DollarSign className="h-6 w-6" />Payroll Management</h1>
        <Button className="gap-2"><Play className="h-4 w-4" />Run Payroll</Button>
      </div>

      <div className="grid sm:grid-cols-3 gap-4 mb-8">
        <Card><CardContent className="pt-6 text-center"><p className="text-sm text-gray-500">Active Staff</p><p className="text-3xl font-bold">{staff.length}</p></CardContent></Card>
        <Card><CardContent className="pt-6 text-center"><p className="text-sm text-gray-500">Monthly Payroll</p><p className="text-3xl font-bold">{formatCurrency(staff.reduce((s, st) => s + Number(st.salary ?? 0), 0))}</p></CardContent></Card>
        <Card><CardContent className="pt-6 text-center"><p className="text-sm text-gray-500">Records This Month</p><p className="text-3xl font-bold">{records.filter(r => new Date(r.createdAt).getMonth() === new Date().getMonth()).length}</p></CardContent></Card>
      </div>

      <Card>
        <CardContent className="pt-6">
          <DataTable
            columns={[
              { header: 'Employee', accessorKey: 'staff', cell: (d: any) => d.staff?.userId ? <RevealMemberIdentity userId={d.staff.userId} surface="payroll" /> : '—' },
              { header: 'Period', accessorKey: 'periodStart', cell: (d: any) => `${formatDate(d.periodStart)} - ${formatDate(d.periodEnd)}` },
              { header: 'Gross', accessorKey: 'grossSalary', cell: (d: any) => formatCurrency(Number(d.grossSalary)) },
              { header: 'Net', accessorKey: 'netSalary', cell: (d: any) => formatCurrency(Number(d.netSalary)) },
              { header: 'Status', accessorKey: 'status', cell: (d: any) => <Badge variant={(STATUS_COLORS[d.status] ?? 'outline') as any}>{d.status}</Badge> },
              { header: 'Date', accessorKey: 'createdAt', cell: (d: any) => formatDate(d.createdAt) },
            ]}
            data={records}
            loading={loading}
          />
        </CardContent>
      </Card>
    </div>
  )
}
