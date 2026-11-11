'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { ArrowLeft, X, Plus, Sparkles, Save, Eye } from 'lucide-react'
import Link from 'next/link'

const CATEGORIES = ['Devotional', 'Marriage', 'Family', 'Testimony', 'Ministry', 'Youth', 'News']

export default function NewBlogPostPage() {
  const router = useRouter()
  const [formData, setFormData] = useState({
    title: '',
    content: '',
    excerpt: '',
    category: '',
    tags: [] as string[],
    featuredImage: '',
    status: 'DRAFT' as string,
  })
  const [newTag, setNewTag] = useState('')
  const [loading, setLoading] = useState(false)

  function addTag() {
    if (newTag.trim() && !formData.tags.includes(newTag.trim())) {
      setFormData(prev => ({ ...prev, tags: [...prev.tags, newTag.trim()] }))
      setNewTag('')
    }
  }

  async function handleSave(status: string) {
    setLoading(true)
    try {
      const res = await fetch('/api/blog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, status }),
      })
      if (res.ok) {
        router.push('/admin/blog')
      }
    } catch {}
    setLoading(false)
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <div className="flex items-center justify-between mb-6">
        <Link href="/admin/blog" className="inline-flex items-center gap-2 text-gray-600 hover:text-plum-800">
          <ArrowLeft className="h-4 w-4" /> Back to Blog
        </Link>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => handleSave('DRAFT')} disabled={loading} className="gap-2">
            <Save className="h-4 w-4" />Save Draft
          </Button>
          <Button onClick={() => handleSave('PUBLISHED')} disabled={loading} className="gap-2">
            <Eye className="h-4 w-4" />Publish
          </Button>
        </div>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>Post Content</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="title">Title *</Label>
              <Input id="title" placeholder="Enter post title..." className="text-lg" value={formData.title} onChange={e => setFormData(prev => ({ ...prev, title: e.target.value }))} required />
            </div>
            <div>
              <Label htmlFor="excerpt">Excerpt</Label>
              <Textarea id="excerpt" rows={2} placeholder="Brief summary of the post..." value={formData.excerpt} onChange={e => setFormData(prev => ({ ...prev, excerpt: e.target.value }))} />
            </div>
            <div>
              <div className="flex justify-between items-center mb-1">
                <Label htmlFor="content">Content *</Label>
                <Button type="button" variant="outline" size="sm" className="gap-1">
                  <Sparkles className="h-3 w-3" />AI Assist
                </Button>
              </div>
              <Textarea id="content" rows={16} placeholder="Write your post content here... (HTML supported)" value={formData.content} onChange={e => setFormData(prev => ({ ...prev, content: e.target.value }))} className="font-mono text-sm" required />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Post Settings</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="category">Category</Label>
              <select id="category" className="w-full rounded-md border border-gray-300 p-2 text-sm" value={formData.category} onChange={e => setFormData(prev => ({ ...prev, category: e.target.value }))}>
                <option value="">Select category</option>
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <Label>Tags</Label>
              <div className="flex gap-2 mt-1">
                <Input aria-label="New tag" placeholder="Add a tag" value={newTag} onChange={e => setNewTag(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag() } }} />
                <Button type="button" variant="outline" onClick={addTag}><Plus className="h-4 w-4" /></Button>
              </div>
              {formData.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {formData.tags.map(tag => (
                    <Badge key={tag} variant="outline" className="gap-1">{tag}<button onClick={() => setFormData(prev => ({ ...prev, tags: prev.tags.filter(t => t !== tag) }))}><X className="h-3 w-3" /></button></Badge>
                  ))}
                </div>
              )}
            </div>
            <div>
              <Label htmlFor="featuredImage">Featured Image URL</Label>
              <Input id="featuredImage" placeholder="https://..." value={formData.featuredImage} onChange={e => setFormData(prev => ({ ...prev, featuredImage: e.target.value }))} />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
