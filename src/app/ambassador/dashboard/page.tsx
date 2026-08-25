import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Share2, Users, TrendingUp, Link as LinkIcon } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { getOrCreateReferralLinks } from '@/lib/referrals'
import { CopyField } from '@/components/ui/copy-field'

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
    { label: 'Active links', value: String(links.length), icon: Share2, tone: 'rose' },
    { label: 'Total referrals', value: String(totalConversions), icon: Users, tone: 'emerald' },
    { label: 'Link clicks', value: String(totalClicks), icon: LinkIcon, tone: 'plum' },
    { label: 'Conversion rate', value: conversionRate, icon: TrendingUp, tone: 'rose' },
  ]

  const toneClass: Record<string, string> = {
    rose: 'bg-rose-100 text-plum-800',
    emerald: 'bg-emerald-100 text-emerald-600',
    plum: 'bg-plum-100 text-plum-800',
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Ambassador Overview</h1>
          <p className="text-slate-500">
            Track your impact, share MyVow with others, and monitor referrals.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {stats.map((stat) => (
          <Card
            key={stat.label}
            className="rounded-2xl shadow-sm border-slate-200/60 overflow-hidden group hover:border-rose-300 transition-colors"
          >
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                  <p className="text-3xl font-bold text-slate-900 mt-2">{stat.value}</p>
                </div>
                <div
                  className={`w-12 h-12 ${toneClass[stat.tone]} rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform`}
                >
                  <stat.icon className="w-6 h-6" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="md:col-span-2 rounded-2xl shadow-sm border-slate-200/60">
          <CardHeader>
            <CardTitle className="text-lg text-slate-800">Your referral links</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-md border overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b">
                  <tr>
                    <th className="px-4 py-3 font-medium text-slate-500">Link</th>
                    <th className="px-4 py-3 font-medium text-slate-500 text-right">Clicks</th>
                    <th className="px-4 py-3 font-medium text-slate-500 text-right">Signups</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {links.map((link) => (
                    <tr key={link.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{link.label}</p>
                        <p className="text-xs text-slate-500 font-mono">/r/{link.code}</p>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">{link.clicks}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{link.conversions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-slate-500 mt-4">
              You have {publishedPosts} published blog post{publishedPosts === 1 ? '' : 's'}.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl shadow-sm border-slate-200/60">
          <CardHeader>
            <CardTitle className="text-lg text-slate-800">Quick share</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {links.map((link) => (
              <div
                key={link.id}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50 hover:border-rose-300 transition-colors group"
              >
                <div className="flex justify-between items-center mb-2">
                  <span className="font-medium text-sm text-slate-800">{link.label}</span>
                  <LinkIcon className="w-4 h-4 text-slate-400 group-hover:text-rose-400" />
                </div>
                <CopyField value={`${siteUrl}/r/${link.code}`} />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
