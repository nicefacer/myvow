'use client'

import { AICreator } from '@/components/AICreator'
import { useToast } from '@/components/ui/use-toast'

export default function CoachBlogCreatePage() {
  const { toast } = useToast()

  const handleSubmit = (content: string, title: string) => {
    // In a real app, this would POST to /api/content
    toast({
      title: 'Blog Post Submitted',
      description: `"${title}" has been sent to admin for approval.`,
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Create Blog Post</h1>
        <p className="text-gray-500 text-sm mt-1">Use ChatRestore to draft your blog post, edit it, and submit for approval.</p>
      </div>
      
      <AICreator contentType="blog" onSubmit={handleSubmit} />
    </div>
  )
}
