'use client'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Megaphone } from 'lucide-react'

export default function AdminAmbassadorApplicationsPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Megaphone className="h-6 w-6" /> Ambassador Applications
        </h1>
        <p className="text-gray-500 text-sm mt-1">Review and manage pending global ambassador applications.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pending Applications</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="py-8 text-center text-gray-500">
            No pending applications found.
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
