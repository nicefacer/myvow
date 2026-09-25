'use client'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { LineChart, BarChart, TrendingUp, Users, Download, Mail } from 'lucide-react'

export default function NewsletterAnalyticsGathering() {
  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold font-serif text-gray-900">B2B Mega-Ministry Analytics</h1>
          <p className="text-gray-500 mt-1">Anonymized macro-trend tracking across ChatRestore and Matrimony+ for publishing newsletters.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="gap-2">
            <Download className="w-4 h-4" /> Export CSV
          </Button>
          <Button className="gap-2 bg-emerald-700 hover:bg-emerald-800 text-white">
            <Mail className="w-4 h-4" /> Generate Newsletter Draft
          </Button>
        </div>
      </div>

      {/* High-level Stats */}
      <div className="grid md:grid-cols-3 gap-6">
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-xl flex items-center justify-center">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div>
              <p className="text-gray-500 text-sm font-medium">Financial Stress Mentions</p>
              <p className="text-2xl font-bold">+42% <span className="text-sm font-normal text-gray-400">(Last 30 days)</span></p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-gray-500 text-sm font-medium">Couples in Pre-Marital</p>
              <p className="text-2xl font-bold">1,248 <span className="text-sm font-normal text-gray-400">Active</span></p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-xl flex items-center justify-center">
              <BarChart className="w-6 h-6" />
            </div>
            <div>
              <p className="text-gray-500 text-sm font-medium">Top Regional Issue</p>
              <p className="text-2xl font-bold">Isolation <span className="text-sm font-normal text-gray-400">(South East)</span></p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>ChatRestore Marital Stress Index</CardTitle>
            <CardDescription>Aggregate AI triage categorization (HIPAA-Compliant)</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 bg-gray-50 border border-dashed rounded-lg flex items-center justify-center text-gray-400">
              [ Macro Trend Chart Visualization Placeholder ]
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Matrimony+ Engagement Velocity</CardTitle>
            <CardDescription>Pacing of curriculum completion vs crisis relapse</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 bg-gray-50 border border-dashed rounded-lg flex items-center justify-center text-gray-400">
              [ Geographic Heatmap Visualization Placeholder ]
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Newsletter Content Compiler</CardTitle>
          <CardDescription>Review automated insights before publishing to institutional subscribers ($500-$2,500/mo tier)</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="p-4 bg-gray-100 rounded-md text-sm text-gray-800 space-y-2 font-mono">
            <p><strong>Insight 1:</strong> In Region X, marital communication regarding financial stress has scaled by 40% over the last 6 months.</p>
            <p><strong>Insight 2:</strong> Pre-marital courses show a 15% drop in completion rates in urban demographics.</p>
            <p><strong>Recommendation:</strong> Parachurch organizations should prioritize financial unity resources for Q4 planning.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
