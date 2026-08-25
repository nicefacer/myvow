'use client'

import { AICreator } from '@/components/AICreator'
import { useToast } from '@/components/ui/use-toast'

export default function CoachProgramsPage() {
  const { toast } = useToast()

  const handleSubmit = (content: string, title: string) => {
    toast({
      title: 'Program Submitted',
      description: `"${title}" has been sent to admin for approval.`,
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Create a Program</h1>
        <p className="text-gray-500 text-sm mt-1">Draft your new coaching program using AI, edit the details, and submit for approval.</p>
      </div>
      
      <AICreator contentType="programs" onSubmit={handleSubmit} />
    </div>
  )
}
