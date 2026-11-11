import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { format } from 'date-fns'

export const metadata = {
  title: 'Pathways & Knowledge Base | ChatRestore',
}

export const dynamic = 'force-dynamic'

/**
 * Pathways are not a standalone model: an active pathway is recorded on each
 * case profile and materialised as a RestorationPlan with seven PlanDays. This
 * page reports on what actually exists, alongside the knowledge base the model
 * retrieves from.
 */
export default async function PathwayContentPage() {
  const [pathwayGroups, recentPlans, articles, articleCount] = await Promise.all([
    prisma.restorationPlan.groupBy({
      by: ['pathway'],
      _count: { pathway: true },
      orderBy: { _count: { pathway: 'desc' } },
    }),
    prisma.restorationPlan.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        pathway: true,
        status: true,
        startDate: true,
        createdAt: true,
        _count: { select: { days: true } },
      },
    }),
    prisma.knowledgeBaseArticle.findMany({
      where: { isActive: true },
      orderBy: { updatedAt: 'desc' },
      take: 15,
      select: {
        id: true,
        title: true,
        category: true,
        reference: true,
        isPremium: true,
        updatedAt: true,
      },
    }),
    prisma.knowledgeBaseArticle.count({ where: { isActive: true } }),
  ])

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-gray-900">
          Pathways &amp; Knowledge Base
        </h1>
        <p className="text-gray-500 mt-2">
          Restoration pathways in use, and the scripture library the model retrieves from.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pathways in use</CardTitle>
          <CardDescription>
            Counted from the restoration plans generated for members.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pathwayGroups.length === 0 ? (
            <p className="text-sm text-gray-500 py-8 text-center">
              No restoration plans have been generated yet.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {pathwayGroups.map((group) => (
                <div key={group.pathway} className="rounded-xl border border-gray-200 p-4">
                  <p className="font-semibold text-gray-900">{group.pathway}</p>
                  <p className="text-sm text-gray-500 mt-1">
                    {group._count.pathway} plan{group._count.pathway === 1 ? '' : 's'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recently generated plans</CardTitle>
        </CardHeader>
        <CardContent>
          {recentPlans.length === 0 ? (
            <p className="text-sm text-gray-500 py-8 text-center">Nothing generated yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b text-gray-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Pathway</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 pr-4 font-medium">Days</th>
                    <th className="py-2 font-medium">Started</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {recentPlans.map((plan) => (
                    <tr key={plan.id}>
                      <td className="py-3 pr-4 font-medium text-gray-900">{plan.pathway}</td>
                      <td className="py-3 pr-4">
                        <Badge variant="outline" className="text-xs">
                          {plan.status}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-gray-600">{plan._count.days}</td>
                      <td className="py-3 text-gray-500">
                        {format(plan.startDate, 'd MMM yyyy')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Knowledge base</CardTitle>
          <CardDescription>{articleCount} active article(s) available to the model.</CardDescription>
        </CardHeader>
        <CardContent>
          {articles.length === 0 ? (
            <p className="text-sm text-gray-500 py-8 text-center">
              The knowledge base is empty. Seed it before relying on retrieval.
            </p>
          ) : (
            <div className="divide-y">
              {articles.map((article) => (
                <div key={article.id} className="py-3 flex flex-wrap items-center gap-3">
                  <span className="font-medium text-gray-900">{article.title}</span>
                  <Badge variant="outline" className="text-xs">
                    {article.category}
                  </Badge>
                  {article.isPremium && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-rose-100 text-plum-900">
                      PREMIUM
                    </span>
                  )}
                  {article.reference && (
                    <span className="text-xs text-gray-500">{article.reference}</span>
                  )}
                  <span className="text-xs text-gray-500 ml-auto">
                    {format(article.updatedAt, 'd MMM yyyy')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
