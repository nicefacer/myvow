'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Trash2, ExternalLink } from 'lucide-react'
import { useToast } from '@/components/ui/use-toast'

export default function ContentsManagementPage() {
  const [contents, setContents] = useState<any[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const { toast } = useToast()

  useEffect(() => {
    fetchContents()
  }, [])

  const fetchContents = async () => {
    try {
      // We can reuse the approval API but fetch ALL items, or create a specific endpoint
      // For now, let's assume we need to fetch from a new general contents endpoint or we can just fetch from individual endpoints
      const [blogRes, eventRes, prodRes] = await Promise.all([
        fetch('/api/blog'),
        fetch('/api/events'),
        fetch('/api/products'),
      ])

      const blogData = await blogRes.json()
      const eventData = await eventRes.json()
      const prodData = await prodRes.json()

      const all = [
        ...(blogData.posts || []).map((b: any) => ({ ...b, entityType: 'BLOG_POST' })),
        ...(eventData.events || []).map((e: any) => ({ ...e, entityType: 'EVENT', title: e.title })),
        ...(prodData.products || []).map((p: any) => ({ ...p, entityType: 'PRODUCT', title: p.name })),
      ]

      setContents(all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()))
    } catch (error) {
      console.error("Failed to load contents:", error)
    } finally {
      setIsLoading(false)
    }
  }

  const handleDelete = async (id: string, type: string) => {
    if (!confirm("Are you sure you want to delete this content? This cannot be undone.")) return;

    try {
      const res = await fetch(`/api/admin/contents-management`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, type })
      })

      if (!res.ok) throw new Error('Failed to delete')

      setContents(contents.filter(c => c.id !== id))
      toast({ title: 'Content deleted successfully' })
    } catch (error) {
      toast({ title: 'Error deleting content', variant: 'destructive' })
    }
  }

  if (isLoading) return <div className="p-8 text-center text-gray-500">Loading contents...</div>

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Contents Management</h1>
        <p className="text-muted-foreground">Manage and delete live content published by users.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>All Published Contents</CardTitle>
          <CardDescription>View all content across the platform. Only admins can delete user-submitted content here.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {contents.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-8">No contents found.</p>
            ) : (
              contents.map((item) => (
                <div key={item.id} className="flex items-center justify-between p-4 border rounded-lg bg-gray-50">
                  <div>
                    <h4 className="font-semibold">{item.title}</h4>
                    <div className="flex gap-4 text-xs text-gray-500 mt-1">
                      <span className="bg-gray-200 px-2 py-1 rounded">{item.entityType}</span>
                      <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => window.open(`/${item.entityType.toLowerCase().replace('_', 's/')}/${item.slug || item.id}`, '_blank')}>
                      <ExternalLink className="w-4 h-4 mr-2" />
                      View
                    </Button>
                    <Button variant="destructive" size="sm" onClick={() => handleDelete(item.id, item.entityType)}>
                      <Trash2 className="w-4 h-4 mr-2" />
                      Delete
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
