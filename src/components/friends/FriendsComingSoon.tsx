import { Users } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'

/**
 * Friends is a full, all-plans feature (invites, follow/feed, friend chat,
 * affiliate payout) built out in Slice 5. This placeholder exists so the
 * sidebar link added in Slice 1 resolves to a real page rather than a dead
 * link while that slice is built.
 */
export function FriendsComingSoon() {
  return (
    <div className="max-w-2xl">
      <Card>
        <CardContent className="p-10 text-center space-y-4">
          <span className="w-14 h-14 rounded-full bg-plum-100 flex items-center justify-center mx-auto">
            <Users className="w-7 h-7 text-plum-600" />
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Friends</h1>
          <p className="text-slate-600 leading-relaxed">
            Invite friends, follow their journey, chat, and earn when they join through you. We&rsquo;re
            building this out now — it will be available to every plan.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
