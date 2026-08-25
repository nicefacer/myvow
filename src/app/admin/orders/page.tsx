'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { DataTable } from '@/components/ui/data-table'
import { formatCurrency, formatDate } from '@/lib/utils'
import { ShoppingBag, Eye, Truck } from 'lucide-react'

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/orders')
      .then(r => r.json())
      .then(data => setOrders(data.orders ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const STATUS_COLORS: Record<string, string> = {
    PAID: 'success', PENDING: 'warning', FAILED: 'destructive', REFUNDED: 'outline',
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2"><ShoppingBag className="h-6 w-6" />Order Management</h1>
      </div>

      <Card>
        <CardContent className="pt-6">
          <DataTable
            columns={[
              { header: 'Order #', accessorKey: 'orderNumber' },
              { header: 'Items', accessorKey: 'items', cell: (d: any) => d.items?.length ?? 0 },
              { header: 'Total', accessorKey: 'total', cell: (d: any) => formatCurrency(Number(d.total)) },
              { header: 'Payment', accessorKey: 'paymentStatus', cell: (d: any) => <Badge variant={(STATUS_COLORS[d.paymentStatus] ?? 'outline') as any}>{d.paymentStatus}</Badge> },
              { header: 'Fulfillment', accessorKey: 'fulfillmentStatus', cell: (d: any) => <Badge variant="outline">{d.fulfillmentStatus}</Badge> },
              { header: 'Date', accessorKey: 'createdAt', cell: (d: any) => formatDate(d.createdAt) },
            ]}
            data={orders}
            loading={loading}
          />
        </CardContent>
      </Card>
    </div>
  )
}
