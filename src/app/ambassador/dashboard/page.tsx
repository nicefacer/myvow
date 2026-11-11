import Link from 'next/link'
import { Share2, Users, TrendingUp, Link as LinkIcon } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { getOrCreateReferralLinks } from '@/lib/referrals'
import { CopyField } from '@/components/ui/copy-field'
import { AlertsStrip } from '@/components/notifications/AlertsStrip'
import { loadAlerts } from '@/lib/notifications/alerts'

export const dynamic = 'force-dynamic'

export default async function AmbassadorDashboardOverview() {
  const user = await requireUser('/auth/a/login')
  const links = await getOrCreateReferralLinks(user.id)

  const totalClicks = links.reduce((sum, link) => sum + link.clicks, 0)
  const totalConversions = links.reduce((sum, link) => sum + link.conversions, 0)
  const conversionRate =
    totalClicks > 0 ? `${((totalConversions / totalClicks) * 100).toFixed(1)}%` : '—'

  // Content this ambassador has authored, as a measure of their contribution.
  const publishedPosts = await prisma.blogPost.count({
    where: { authorId: user.id, status: 'PUBLISHED' },
  })

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? ''

  const stats = [
    { label: 'Active links', value: String(links.length), icon: Share2 },
    { label: 'Total referrals', value: String(totalConversions), icon: Users },
    { label: 'Link clicks', value: String(totalClicks), icon: LinkIcon },
    { label: 'Conversion rate', value: conversionRate, icon: TrendingUp },
  ]

  const alerts = await loadAlerts(user.id)

  return (
    <div className="space-y-6">
      <AlertsStrip alerts={alerts} centerHref="/ambassador/dashboard/notifications" />
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Ambassador Overview
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Track your impact, share MyVow with others, and monitor referrals.
          </p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <div key={stat.label} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="w-10 h-10 rounded-lg bg-plum-50 flex items-center justify-center">
              <stat.icon className="w-5 h-5 text-plum-800" />
            </div>
            <div className="mt-4">
              <p className="text-sm font-medium text-slate-500">{stat.label}</p>
              <h3 className="text-2xl font-bold text-slate-900 mt-1">{stat.value}</h3>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Referral links */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-100 bg-slate-50/50">
            <h2 className="font-bold text-slate-900">Your referral links</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-100">
                <tr>
                  <th className="px-5 py-3 font-medium text-slate-500">Link</th>
                  <th className="px-5 py-3 font-medium text-slate-500 text-right">Clicks</th>
                  <th className="px-5 py-3 font-medium text-slate-500 text-right">Signups</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {links.map((link) => (
                  <tr key={link.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900">{link.label}</p>
                      <p className="text-xs text-slate-500 font-mono">/r/{link.code}</p>
                    </td>
                    <td className="px-5 py-3 text-right text-slate-600">{link.clicks}</td>
                    <td className="px-5 py-3 text-right text-slate-600">{link.conversions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500 px-5 py-4 border-t border-slate-100">
            You have {publishedPosts} published blog post{publishedPosts === 1 ? '' : 's'}.
          </p>
        </div>

        {/* Right column: hero + quick share */}
        <div className="space-y-6">
          <div className="mv-gradient-hero rounded-xl p-6 text-white shadow-md relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-20">
              <Share2 className="w-24 h-24" />
            </div>
            <h3 className="font-bold text-lg mb-2 relative z-10">Spread the word</h3>
            <p className="text-white/75 text-sm mb-4 max-w-[220px] relative z-10">
              Every share helps another home find restoration. Copy a link and send it on.
            </p>
            <Link
              href="/ambassador/dashboard/referrals"
              className="inline-block bg-white text-plum-900 font-bold px-4 py-2 rounded-lg text-sm hover:bg-mv-mist transition-colors relative z-10"
            >
              Manage referrals &rarr;
            </Link>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-4">Quick share</h3>
            <div className="space-y-4">
              {links.map((link) => (
                <div
                  key={link.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50 hover:border-rose-300 transition-colors group"
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="font-medium text-sm text-slate-800">{link.label}</span>
                    <LinkIcon className="w-4 h-4 text-slate-500 group-hover:text-rose-400" />
                  </div>
                  <CopyField value={`${siteUrl}/r/${link.code}`} label="Referral link" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
