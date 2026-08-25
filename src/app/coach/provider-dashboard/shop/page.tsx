'use client'

import { AICreator } from '@/components/AICreator'
import { useToast } from '@/components/ui/use-toast'

export default function CoachShopPage() {
  const { toast } = useToast()

  const handleSubmit = (content: string, title: string) => {
    toast({
      title: 'Product Submitted',
      description: `"${title}" has been sent to admin for approval.`,
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Create a Product</h1>
        <p className="text-gray-500 text-sm mt-1">Draft compelling descriptions for your store products.</p>
      </div>
      
      <AICreator contentType="shop" onSubmit={handleSubmit} />
    </div>
  )
}
