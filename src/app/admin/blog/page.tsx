'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { DataTable } from '@/components/ui/data-table'
import { formatDate } from '@/lib/utils'
import { BookOpen, Plus, Eye, Edit } from 'lucide-react'
import Link from 'next/link'

export default function AdminBlogPage() {
  const [posts, setPosts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/blog')
      .then(r => r.json())
      .then(data => setPosts(data.posts ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2"><BookOpen className="h-6 w-6" />Blog Management</h1>
        <Link href="/admin/blog/new"><Button className="gap-2"><Plus className="h-4 w-4" />New Post</Button></Link>
      </div>

      <Card>
        <CardContent className="pt-6">
          <DataTable
            columns={[
              { header: 'Title', accessorKey: 'title' },
              { header: 'Author', accessorKey: 'author', cell: (d: any) => `${d.author?.firstName ?? ''} ${d.author?.lastName ?? ''}` },
              { header: 'Category', accessorKey: 'category', cell: (d: any) => d.category ? <Badge variant="outline">{d.category}</Badge> : '-' },
              { header: 'Status', accessorKey: 'status', cell: (d: any) => <Badge variant={d.status === 'PUBLISHED' ? 'success' : 'outline'}>{d.status}</Badge> },
              { header: 'Views', accessorKey: 'views' },
              { header: 'Comments', accessorKey: '_count', cell: (d: any) => d._count?.comments ?? 0 },
              { header: 'Published', accessorKey: 'publishedAt', cell: (d: any) => d.publishedAt ? formatDate(d.publishedAt) : 'Draft' },
            ]}
            data={posts}
            loading={loading}
          />
        </CardContent>
      </Card>
    </div>
  )
}
