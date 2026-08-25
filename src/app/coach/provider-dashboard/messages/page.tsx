import { MessageSquare } from 'lucide-react'
import { NotBuiltNotice } from '@/components/ui/not-built-notice'
import { requireUser } from '@/lib/session'

export const metadata = { title: 'Messages | MyVow' }

export const dynamic = 'force-dynamic'

export default async function CoachMessagesPage() {
  await requireUser('/auth/o/login')

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Messages</h1>
        <p className="text-slate-500 mt-1">Direct conversations with the couples you serve.</p>
      </div>

      <NotBuiltNotice
        feature="Coach messaging"
        detail="There is no Message or Conversation model in the schema, so there is nothing to display. Ask for direct messaging and it can be added — model, API and UI."
      />

      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
        <MessageSquare className="w-10 h-10 text-slate-300 mx-auto mb-4" />
        <p className="text-sm text-slate-500">No conversations.</p>
      </div>
    </div>
  )
}
