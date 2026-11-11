'use client'

// Access: the layout.tsx beside this file holds the access check (requireAdminPage)
// for this page and everything under it; moving or converting this page moves it
// out from under that check.

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { formatCurrency } from '@/lib/utils'
import { BarChart3, TrendingUp, Users, ShoppingBag, Heart, Download, Calendar, DollarSign } from 'lucide-react'
import { RevealMemberIdentity } from '@/components/identity/RevealMemberIdentity'

export default function ReportsPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/reports?type=overview')
      .then(r => r.json())
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 mb-8">
          {Array.from({ length: 4 }).map((_, i) => <Card key={i} className="animate-pulse"><CardContent className="pt-6 h-24" /></Card>)}
        </div>
      </div>
    )
  }

  const overview = data?.overview
  const monthly = data?.monthlyRevenue ?? []
  // A granted staff member is sent the head counts only, with no revenue fields
  // at all, and the page has to read that as "not for you" rather than "none":
  // a $0.00 card or a "No payments yet" list would state a fact about the
  // business that is really an absence of permission. Each section is therefore
  // drawn only when the field behind it came back.
  const showSubscriptions = overview?.subscriptions !== undefined
  const showOrders = overview?.orders !== undefined
  const showMonthly = data?.monthlyRevenue !== undefined
  const showPayments = data?.recentPayments !== undefined

  return (
    <div className="min-h-screen bg-gray-50">
      <section className="bg-gradient-to-r from-gray-800 to-gray-900 text-white py-12">
        <div className="container mx-auto px-4 flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold font-serif">Reports & Analytics</h1>
            <p className="text-gray-400 mt-2">Comprehensive ministry performance dashboard</p>
          </div>
          <Button variant="outline" className="gap-2 text-white border-white/30 hover:bg-white/10">
            <Download className="h-4 w-4" />Export Report
          </Button>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8">
        {/* KPI Cards */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {showSubscriptions && <Card>
            <CardContent className="flex items-center gap-4 pt-6">
              <div className="p-3 bg-rose-100 rounded-lg"><DollarSign className="h-6 w-6 text-plum-800" /></div>
              <div>
                <p className="text-sm text-gray-500">ChatRestore Revenue</p>
                <p className="text-2xl font-bold">{formatCurrency(overview?.subscriptions?.total ?? 0)}</p>
                <p className="text-xs text-gray-500">{overview?.subscriptions?.count ?? 0} payments</p>
              </div>
            </CardContent>
          </Card>}
          {showOrders && <Card>
            <CardContent className="flex items-center gap-4 pt-6">
              <div className="p-3 bg-blue-100 rounded-lg"><ShoppingBag className="h-6 w-6 text-blue-600" /></div>
              <div>
                <p className="text-sm text-gray-500">Shop Revenue</p>
                <p className="text-2xl font-bold">{formatCurrency(overview?.orders?.total ?? 0)}</p>
                <p className="text-xs text-gray-500">{overview?.orders?.count ?? 0} orders</p>
              </div>
            </CardContent>
          </Card>}
          <Card>
            <CardContent className="flex items-center gap-4 pt-6">
              <div className="p-3 bg-green-100 rounded-lg"><Users className="h-6 w-6 text-green-600" /></div>
              <div>
                <p className="text-sm text-gray-500">Total Users</p>
                <p className="text-2xl font-bold">{overview?.users ?? 0}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-4 pt-6">
              <div className="p-3 bg-purple-100 rounded-lg"><Heart className="h-6 w-6 text-purple-600" /></div>
              <div>
                <p className="text-sm text-gray-500">Volunteers</p>
                <p className="text-2xl font-bold">{overview?.volunteers ?? 0}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Monthly subscription revenue */}
        {showMonthly && <Card className="mb-8">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5" />Monthly ChatRestore Revenue (12 Months)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-end gap-2 h-48">
              {monthly.length > 0 ? monthly.map((m: any, i: number) => {
                const maxVal = Math.max(...monthly.map((x: any) => Number(x.total)))
                const height = maxVal > 0 ? (Number(m.total) / maxVal) * 100 : 0
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1">
                    <span className="text-xs text-gray-500">{formatCurrency(Number(m.total))}</span>
                    <div className="w-full bg-rose-400 rounded-t" style={{ height: `${height}%`, minHeight: '2px' }} />
                    <span className="text-xs text-gray-500">{new Date(m.month).toLocaleDateString('en', { month: 'short' })}</span>
                  </div>
                )
              }) : (
                <div className="flex items-center justify-center w-full h-full text-gray-500">
                  <p>No revenue data yet</p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>}

        {/* Recent subscription payments */}
        {showPayments && <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><TrendingUp className="h-5 w-5" />Recent Payments</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="divide-y">
              {data?.recentPayments?.map((p: any) => (
                <div key={p.id} className="flex items-center justify-between py-3">
                  <div>
                    {p.user?.id ? (
                      <RevealMemberIdentity userId={p.user.id} surface="reports" />
                    ) : (
                      <p className="font-medium">Unknown member</p>
                    )}
                    <p className="text-xs text-gray-500">{p.description ?? 'ChatRestore'} · {new Date(p.createdAt).toLocaleDateString()}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-plum-800">{formatCurrency(Number(p.amount))}</p>
                    <Badge variant="outline" className="text-xs">{p.paymentMethod}</Badge>
                  </div>
                </div>
              )) ?? <p className="text-gray-500 text-center py-6">No payments yet</p>}
            </div>
          </CardContent>
        </Card>}
      </div>
    </div>
  )
}
