'use client'

import { useState, useEffect, useRef } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Upload, Image as ImageIcon, File, Trash2, Copy, Check } from 'lucide-react'
import Image from 'next/image'

interface MediaItem {
  id: string; filename: string; url: string
  mimeType: string; size: number; createdAt: string
}

export default function AdminMediaPage() {
  const [media, setMedia] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch('/api/media')
      .then(r => r.json())
      .then(data => setMedia(data.media ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files?.length) return
    setUploading(true)
    for (const file of Array.from(files)) {
      const formData = new FormData()
      formData.append('file', file)
      try {
        const res = await fetch('/api/media', { method: 'POST', body: formData })
        if (res.ok) {
          const data = await res.json()
          setMedia(prev => [data.media, ...prev])
        }
      } catch {}
    }
    setUploading(false)
    if (fileRef.current) fileRef.current.value = ''
  }

  function copyUrl(url: string) {
    navigator.clipboard.writeText(url)
    setCopied(url)
    setTimeout(() => setCopied(null), 2000)
  }

  function formatSize(bytes: number) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1048576).toFixed(1)} MB`
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2"><ImageIcon className="h-6 w-6" />Media Library</h1>
        <Button className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
          <Upload className="h-4 w-4" />{uploading ? 'Uploading...' : 'Upload Files'}
        </Button>
        <input aria-label="Upload media file" ref={fileRef} type="file" multiple accept="image/*,.pdf" className="hidden" onChange={handleUpload} />
      </div>

      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="aspect-square bg-gray-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : media.length === 0 ? (
        <Card>
          <CardContent className="text-center py-20">
            <Upload className="h-16 w-16 mx-auto mb-4 text-gray-300" />
            <h3 className="text-lg font-semibold mb-2">No media uploaded yet</h3>
            <p className="text-gray-500 mb-4">Upload images and files to use across the site.</p>
            <Button onClick={() => fileRef.current?.click()}>Upload Your First File</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {media.map(item => (
            <Card key={item.id} className="overflow-hidden group">
              <div className="aspect-square bg-gray-100 relative">
                {item.mimeType.startsWith('image/') ? (
                  <Image src={item.url} alt={item.filename} fill className="object-cover" />
                ) : (
                  <div className="flex items-center justify-center h-full"><File className="h-12 w-12 text-gray-500" /></div>
                )}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                  <Button size="sm" variant="outline" className="text-white border-white hover:bg-white/20" onClick={() => copyUrl(item.url)}>
                    {copied === item.url ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  </Button>
                </div>
              </div>
              <CardContent className="p-2">
                <p className="text-xs font-medium truncate">{item.filename}</p>
                <p className="text-xs text-gray-500">{formatSize(item.size)}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
