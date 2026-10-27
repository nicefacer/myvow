'use client'

// Access: the layout.tsx beside this file holds this page's access check (requireAdminPage);
// moving or converting this page moves it out from under that check.

import { useState, useEffect } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { DataTable } from '@/components/ui/data-table'
import { formatDate } from '@/lib/utils'
import { Calendar, Plus } from 'lucide-react'

export default function AdminEventsPage() {
  const [events, setEvents] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/events')
      .then(r => r.json())
      .then(data => setEvents(data.events ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2"><Calendar className="h-6 w-6" />Event Management</h1>
        <Button className="gap-2"><Plus className="h-4 w-4" />New Event</Button>
      </div>

      <Card>
        <CardContent className="pt-6">
          <DataTable
            columns={[
              { header: 'Event', accessorKey: 'title' },
              { header: 'Type', accessorKey: 'type', cell: (d: any) => <Badge variant="outline">{d.type}</Badge> },
              { header: 'Date', accessorKey: 'startDate', cell: (d: any) => formatDate(d.startDate) },
              { header: 'Location', accessorKey: 'location', cell: (d: any) => d.location ?? (d.isVirtual ? 'Virtual' : 'TBD') },
              { header: 'Registrations', accessorKey: '_count', cell: (d: any) => `${d._count?.registrations ?? 0}${d.capacity ? `/${d.capacity}` : ''}` },
              { header: 'Volunteers', accessorKey: '_countVol', cell: (d: any) => d._count?.volunteers ?? 0 },
              { header: 'Status', accessorKey: 'status', cell: (d: any) => <Badge variant={d.status === 'PUBLISHED' ? 'success' : 'outline'}>{d.status}</Badge> },
            ]}
            data={events}
            loading={loading}
          />
        </CardContent>
      </Card>
    </div>
  )
}
