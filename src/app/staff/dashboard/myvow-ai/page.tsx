import type { Metadata } from 'next'
import { Sparkles } from 'lucide-react'
import { ChatInterface } from '@/components/myvow-ai/ChatInterface'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = { title: 'MyVow AI · MyVow' }

export const dynamic = 'force-dynamic'

export default async function StaffMyVowAIPage() {
  const user = await requireUser('/auth/s/login')

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-mv-rose" />
          MyVow AI
        </h1>
        <p className="text-slate-500 mt-1">
          Hello {user.firstName} — scripture-anchored guidance, any hour of the day.
        </p>
      </div>
      <ChatInterface />
    </div>
  )
}
