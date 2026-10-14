import { HeartHandshake } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'

/**
 * "Start Your Restoration" is NOT a tier feature -- it is a separate monthly
 * paid plan (founder-led training + progress tracker, 7 days to 9 months)
 * that ships in a later slice. Shown here as a real, no-dead-link page so the
 * sidebar's "Soon" pill has somewhere to go; there is no purchase flow yet.
 */
export function StartYourRestorationComingSoon() {
  return (
    <div className="max-w-2xl">
      <Card className="border-rose-200">
        <CardContent className="p-10 text-center space-y-4">
          <span className="w-14 h-14 rounded-full bg-rose-100 flex items-center justify-center mx-auto">
            <HeartHandshake className="w-7 h-7 text-rose-600" />
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Start Your Restoration</h1>
          <p className="text-slate-600 leading-relaxed">
            A step-by-step training led personally by MyVow&rsquo;s founder, Ivuoma Chimaobi, with a guided
            progress tracker — anywhere from 7 days to 9 months, depending on where you&rsquo;re starting
            from. This is a separate program from your MyVow plan, and it&rsquo;s coming soon.
          </p>
          <p className="text-sm text-slate-400">
            We&rsquo;ll let you know the moment enrollment opens. No purchase is available yet.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
