'use client'

import { useState } from 'react'
import { DataTable } from '@/components/ui/data-table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useStaff } from '@/hooks/use-staff'
import { formatCurrency, formatDate } from '@/lib/utils'
import { UserPlus, FileText, Calendar, DollarSign } from 'lucide-react'

const columns = [
  {
    accessorKey: "user",
    header: "Staff Member",
    cell: ({ row }: any) => (
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-rose-100 flex items-center justify-center font-medium">
          {row.original.user.firstName[0]}{row.original.user.lastName[0]}
        </div>
        <div>
          <div className="font-medium">{row.original.user.firstName} {row.original.user.lastName}</div>
          <div className="text-sm text-gray-500">{row.original.user.email}</div>
        </div>
      </div>
    ),
  },
  {
    accessorKey: "position",
    header: "Position",
    cell: ({ row }: any) => (
      <div>
        <div>{row.original.position}</div>
        <div className="text-xs text-gray-500">{row.original.department}</div>
      </div>
    ),
  },
  {
    accessorKey: "salary",
    header: "Monthly Salary",
    cell: ({ row }: any) => formatCurrency(row.original.salary),
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }: any) => (
      <Badge variant={
        row.original.status === 'ACTIVE' ? 'default' :
        row.original.status === 'ON_LEAVE' ? 'secondary' : 'destructive'
      }>
        {row.original.status.replace('_', ' ')}
      </Badge>
    ),
  },
  {
    accessorKey: "lastPayroll",
    header: "Last Paid",
    cell: ({ row }: any) => {
      const lastPay = row.original.payrollRecords?.[0]
      return lastPay ? (
        <div className="text-sm">
          <div>{formatDate(lastPay.periodEnd)}</div>
          <div className="text-green-600 font-medium">{formatCurrency(lastPay.netSalary)}</div>
        </div>
      ) : <span className="text-gray-400">Not yet paid</span>
    },
  },
  {
    id: "actions",
    header: "",
    cell: ({ row }: any) => (
      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="gap-1">
          <FileText className="w-3 h-3" /> Profile
        </Button>
        <Button variant="outline" size="sm" className="gap-1">
          <DollarSign className="w-3 h-3" /> Payroll
        </Button>
      </div>
    ),
  },
]

export default function StaffManagementPage() {
  const { staff, loading } = useStaff()
  const [activeTab, setActiveTab] = useState('all')

  const filteredStaff = staff?.filter(s => 
    activeTab === 'all' ? true : s.status === activeTab.toUpperCase()
  ) || []

  const stats = {
    total: staff?.length || 0,
    active: staff?.filter(s => s.status === 'ACTIVE').length || 0,
    onLeave: staff?.filter(s => s.status === 'ON_LEAVE').length || 0,
    pendingPayroll: staff?.filter(s => 
      s.status === 'ACTIVE' && 
      (!s.payrollRecords?.[0] || 
       new Date(s.payrollRecords[0].periodEnd) < new Date(Date.now() - 30*24*60*60*1000))
    ).length || 0
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Staff Management</h1>
          <p className="text-gray-500">Manage team members, roles, and payroll</p>
        </div>
        <Button>
          <UserPlus className="w-4 h-4 mr-2" />
          Add Staff Member
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Total Staff', value: stats.total, icon: UserPlus, color: 'blue' },
          { label: 'Active', value: stats.active, icon: Calendar, color: 'green' },
          { label: 'On Leave', value: stats.onLeave, icon: Calendar, color: 'amber' },
          { label: 'Pending Payroll', value: stats.pendingPayroll, icon: DollarSign, color: 'red' },
        ].map((stat, i) => (
          <div key={i} className={`p-4 rounded-lg border bg-white`}>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-500">{stat.label}</p>
                <p className="text-2xl font-bold">{stat.value}</p>
              </div>
              <stat.icon className={`w-6 h-6 text-${stat.color}-500`} />
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b">
        {['all', 'ACTIVE', 'ON_LEAVE', 'TERMINATED'].map((status) => (
          <Button
            key={status}
            variant={activeTab === status ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab(status)}
            className="rounded-t-lg border-b-2 border-transparent data-[state=active]:border-plum-800"
          >
            {status === 'all' ? 'All Staff' : status.replace('_', ' ')}
          </Button>
        ))}
      </div>

      <DataTable 
        columns={columns} 
        data={filteredStaff} 
        loading={loading}
      />
    </div>
  )
}