'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { X, Plus, Upload } from 'lucide-react'

interface ProductFormProps {
  product?: any
  onSubmit: (data: any) => Promise<void>
  onCancel: () => void
}

const CATEGORIES = ['Books', 'Apparel', 'Devotionals', 'Music', 'Art', 'Accessories', 'Gift Cards', 'Other']

export default function ProductForm({ product, onSubmit, onCancel }: ProductFormProps) {
  const [formData, setFormData] = useState({
    name: product?.name ?? '',
    slug: product?.slug ?? '',
    description: product?.description ?? '',
    category: product?.category ?? '',
    price: product?.price ?? '',
    compareAtPrice: product?.compareAtPrice ?? '',
    inventory: product?.inventory ?? 0,
    tags: product?.tags ?? [],
    featured: product?.featured ?? false,
    status: product?.status ?? 'DRAFT',
    proceedsTo: product?.proceedsTo ?? '',
  })
  const [newTag, setNewTag] = useState('')
  const [loading, setLoading] = useState(false)

  function handleNameChange(name: string) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    setFormData(prev => ({ ...prev, name, slug }))
  }

  function addTag() {
    if (newTag.trim() && !formData.tags.includes(newTag.trim())) {
      setFormData(prev => ({ ...prev, tags: [...prev.tags, newTag.trim()] }))
      setNewTag('')
    }
  }

  function removeTag(tag: string) {
    setFormData(prev => ({ ...prev, tags: prev.tags.filter((t: string) => t !== tag) }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      await onSubmit({ ...formData, price: parseFloat(formData.price), compareAtPrice: formData.compareAtPrice ? parseFloat(formData.compareAtPrice) : undefined })
    } catch {}
    setLoading(false)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Card>
        <CardHeader><CardTitle>{product ? 'Edit Product' : 'New Product'}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="name">Product Name *</Label>
              <Input id="name" value={formData.name} onChange={e => handleNameChange(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="slug">URL Slug</Label>
              <Input id="slug" value={formData.slug} onChange={e => setFormData(prev => ({ ...prev, slug: e.target.value }))} />
            </div>
          </div>

          <div>
            <Label htmlFor="description">Description *</Label>
            <Textarea id="description" rows={4} value={formData.description} onChange={e => setFormData(prev => ({ ...prev, description: e.target.value }))} required />
          </div>

          <div>
            <Label htmlFor="category">Category *</Label>
            <select
              id="category"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={formData.category}
              onChange={e => setFormData(prev => ({ ...prev, category: e.target.value }))}
              required
            >
              <option value="">Select category</option>
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="price">Price ($) *</Label>
              <Input id="price" type="number" step="0.01" min="0" value={formData.price} onChange={e => setFormData(prev => ({ ...prev, price: e.target.value }))} required />
            </div>
            <div>
              <Label htmlFor="compare">Compare At Price ($)</Label>
              <Input id="compare" type="number" step="0.01" min="0" value={formData.compareAtPrice} onChange={e => setFormData(prev => ({ ...prev, compareAtPrice: e.target.value }))} />
            </div>
            <div>
              <Label htmlFor="inventory">Inventory</Label>
              <Input id="inventory" type="number" min="0" value={formData.inventory} onChange={e => setFormData(prev => ({ ...prev, inventory: parseInt(e.target.value) || 0 }))} />
            </div>
          </div>

          <div>
            <Label>Tags</Label>
            <div className="flex gap-2 mt-1">
              <Input aria-label="New tag" placeholder="Add a tag" value={newTag} onChange={e => setNewTag(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag() } }} />
              <Button type="button" variant="outline" onClick={addTag}><Plus className="h-4 w-4" /></Button>
            </div>
            {formData.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {formData.tags.map((tag: string) => (
                  <Badge key={tag} variant="outline" className="gap-1">
                    {tag}
                    <button type="button" onClick={() => removeTag(tag)}><X className="h-3 w-3" /></button>
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div>
            <Label htmlFor="proceeds">Proceeds Designation</Label>
            <Input id="proceeds" placeholder="e.g., Marriage Restoration Fund" value={formData.proceedsTo} onChange={e => setFormData(prev => ({ ...prev, proceedsTo: e.target.value }))} />
          </div>

          <div className="flex items-center justify-between">
            <Label>Featured Product</Label>
            <Switch checked={formData.featured} onCheckedChange={v => setFormData(prev => ({ ...prev, featured: v }))} />
          </div>

          <div>
            <Label>Status</Label>
            <div className="flex gap-2 mt-1">
              {['DRAFT', 'PUBLISHED', 'ARCHIVED'].map(s => (
                <Button key={s} type="button" size="sm" variant={formData.status === s ? 'default' : 'outline'} onClick={() => setFormData(prev => ({ ...prev, status: s }))}>
                  {s.charAt(0) + s.slice(1).toLowerCase()}
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-3 justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Saving...' : product ? 'Update Product' : 'Create Product'}</Button>
      </div>
    </form>
  )
}
