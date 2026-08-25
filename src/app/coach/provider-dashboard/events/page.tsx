'use client'

import { AICreator } from '@/components/AICreator'
import { useToast } from '@/components/ui/use-toast'

export default function CoachEventsPage() {
  const { toast } = useToast()

  const handleSubmit = (content: string, title: string) => {
    toast({
      title: 'Event Submitted',
      description: `"${title}" has been sent to admin for approval.`,
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Create an Event</h1>
        <p className="text-gray-500 text-sm mt-1">Plan and draft your upcoming event details.</p>
      </div>
      
      <AICreator contentType="events" onSubmit={handleSubmit} />
    </div>
  )
}
