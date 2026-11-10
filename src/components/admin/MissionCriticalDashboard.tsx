'use client'

import React, { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  TrendingUp,
  DollarSign,
  Users,
  ShieldCheck,
  Building2,
  AlertTriangle,
  HeartHandshake,
  CheckCircle2,
  ArrowUpRight,
  Scale,
  Sparkles,
  RefreshCw,
} from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import type { MissionCriticalMetricsResult } from '@/lib/analytics/mission-critical-metrics'

export function MissionCriticalDashboard({
  initialData,
}: {
  initialData?: MissionCriticalMetricsResult
}) {
  const [data, setData] = useState<MissionCriticalMetricsResult | null>(initialData ?? null)
  const [period, setPeriod] = useState<'7d' | '30d' | '90d' | '12m'>('30d')
  const [loading, setLoading] = useState(!initialData)

  const fetchMetrics = async (selectedPeriod: string) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/metrics/mission-critical?period=${selectedPeriod}`)
      if (res.ok) {
        const json = await res.json()
        setData(json)
      }
    } catch (err) {
      console.error('Failed to load mission-critical metrics', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchMetrics(period)
  }, [period])

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse">
        {Array.from({ length: 5 }).map((_, i) => (
          <Card key={i} className="h-44 bg-gray-100/60" />
        ))}
      </div>
    )
  }

  if (!data) {
    return (
      <div className="p-8 text-center text-gray-500 bg-white rounded-xl border border-dashed">
        Unable to load metrics at this time.
      </div>
    )
  }

  const { arpu, churn, cacLtv, escalateRate, safetyFilter } = data

  return (
    <div className="space-y-6">
      {/* Control Header & Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 rounded-xl border shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <h2 className="text-lg font-bold text-gray-900 tracking-tight">
              Mission-Critical Operational & Commercial Engine
            </h2>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            Core commercial, retention, and safety metrics tracked from Day One for complete fundraising control.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border bg-gray-50 p-1">
            {(['7d', '30d', '90d', '12m'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  period === p
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                {p === '7d' ? '7 Days' : p === '30d' ? '30 Days' : p === '90d' ? '90 Days' : '1 Year'}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-gray-500 hover:text-gray-600"
            onClick={() => fetchMetrics(period)}
            title="Refresh Metrics"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* 5 Core Mission-Critical KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* 1. ARPU (Average Revenue Per User/Church) */}
        <Card className="border-t-4 border-t-plum-800 shadow-sm hover:shadow-md transition-shadow">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                1. Commercial Engine · ARPU
              </span>
              <div className="p-1.5 rounded-lg bg-plum-50 text-plum-800">
                <DollarSign className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold text-gray-900 mt-1">
              ${arpu.arpuUser.toFixed(2)}{' '}
              <span className="text-xs font-normal text-gray-500">/ user · mo</span>
            </CardTitle>
            <CardDescription className="text-xs text-gray-500">
              Blended subscriptions + marketplace commissions
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 text-xs space-y-2.5">
            <div className="flex justify-between items-center py-1 border-b border-gray-100">
              <span className="text-gray-600 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-gray-500" />
                Church Hub ARPU:
              </span>
              <span className="font-semibold text-gray-900">
                ${arpu.arpuChurch.toFixed(2)} / church
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="bg-gray-50 p-2 rounded-lg">
                <p className="text-[11px] text-gray-500">Subscription Rev</p>
                <p className="font-semibold text-gray-800">
                  {formatCurrency(arpu.subscriptionRevenue)}
                </p>
              </div>
              <div className="bg-plum-50/50 p-2 rounded-lg">
                <p className="text-[11px] text-plum-800 font-medium">Marketplace Fees</p>
                <p className="font-semibold text-plum-900">
                  {formatCurrency(arpu.transactionCommissions)}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1">
              <span>Active Base:</span>
              <span>
                <strong>{arpu.activeUsers}</strong> users · <strong>{arpu.activeChurches}</strong> churches
              </span>
            </div>
          </CardContent>
        </Card>

        {/* 2. Churn Rate (SaaS & Church) */}
        <Card className="border-t-4 border-t-amber-500 shadow-sm hover:shadow-md transition-shadow">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                2. Retention · Churn Rate
              </span>
              <Badge
                variant={churn.isEnterpriseTargetMet ? 'default' : 'destructive'}
                className={churn.isEnterpriseTargetMet ? 'bg-emerald-600 text-[11px]' : 'text-[11px]'}
              >
                {churn.isEnterpriseTargetMet ? 'Enterprise Grade' : 'High Risk'}
              </Badge>
            </div>
            <CardTitle className="text-2xl font-bold text-gray-900 mt-1">
              {churn.churchAnnualChurnRate}%{' '}
              <span className="text-xs font-normal text-gray-500">church annual</span>
            </CardTitle>
            <CardDescription className="text-xs text-gray-500">
              Target: below 2.0% annual church attrition
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 text-xs space-y-2.5">
            <div className="flex justify-between items-center py-1 border-b border-gray-100">
              <span className="text-gray-600">SaaS User Monthly Churn:</span>
              <span className="font-semibold text-gray-900">{churn.userMonthlyChurnRate}%</span>
            </div>

            <div className="flex justify-between items-center py-1 border-b border-gray-100">
              <span className="text-gray-600">Church Monthly Churn:</span>
              <span className="font-semibold text-gray-900">{churn.churchMonthlyChurnRate}%</span>
            </div>

            <div className="bg-amber-50/70 p-2 rounded-lg border border-amber-200/50 mt-2">
              <div className="flex items-center gap-1.5 text-amber-900 font-medium text-[11px]">
                <CheckCircle2 className="h-3.5 w-3.5 text-amber-700" />
                Benchmark Status:
              </div>
              <p className="text-[11px] text-amber-800 mt-0.5">
                {churn.churchAnnualChurnRate < 2.0
                  ? `Church churn (${churn.churchAnnualChurnRate}%) demonstrates enterprise-grade retention (< 2%).`
                  : `Church churn (${churn.churchAnnualChurnRate}%) exceeds target threshold (2.0%).`}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 3. CAC-to-LTV Ratio */}
        <Card className="border-t-4 border-t-emerald-600 shadow-sm hover:shadow-md transition-shadow">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                3. Unit Economics · CAC : LTV
              </span>
              <Badge
                variant={cacLtv.isTargetMet ? 'default' : 'outline'}
                className={cacLtv.isTargetMet ? 'bg-emerald-600 text-white text-[10px]' : 'text-amber-700 text-[10px]'}
              >
                Target 1:5+ ({cacLtv.isTargetMet ? 'PASSED' : 'WATCH'})
              </Badge>
            </div>
            <CardTitle className="text-2xl font-bold text-gray-900 mt-1">
              1 : {cacLtv.cacToLtvRatio}{' '}
              <span className="text-xs font-normal text-gray-500">({cacLtv.cacToLtvRatio}x)</span>
            </CardTitle>
            <CardDescription className="text-xs text-gray-500">
              B2B2C Church Hub Distribution Advantage
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 text-xs space-y-2.5">
            <div className="flex justify-between items-center py-1 border-b border-gray-100">
              <span className="text-gray-600">Customer Lifetime Value (LTV):</span>
              <span className="font-semibold text-emerald-700">${cacLtv.userLtv.toFixed(2)}</span>
            </div>

            <div className="flex justify-between items-center py-1 border-b border-gray-100">
              <span className="text-gray-600">Blended CAC (Church + Direct):</span>
              <span className="font-semibold text-gray-900">${cacLtv.blendedCac.toFixed(2)}</span>
            </div>

            <div className="bg-emerald-50/70 p-2 rounded-lg border border-emerald-200/50 mt-2 text-[11px] text-emerald-900">
              <p>
                <strong>B2B2C Leverage:</strong> Church hub CAC (${cacLtv.churchHubB2b2cCac.toFixed(2)}) versus
                direct B2C (${cacLtv.directB2cCac.toFixed(2)}) drives investor-grade efficiency.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 4. Escalate Rate (%) */}
        <Card className="border-t-4 border-t-blue-600 shadow-sm hover:shadow-md transition-shadow">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                4. Marketplace Engine · Escalate Rate
              </span>
              <div className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
                <HeartHandshake className="h-4 w-4" />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold text-gray-900 mt-1">
              {escalateRate.escalateRatePercent}%{' '}
              <span className="text-xs font-normal text-gray-500">of AI triage</span>
            </CardTitle>
            <CardDescription className="text-xs text-gray-500">
              Conversations triggering Christian counselor handoff
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 text-xs space-y-2.5">
            <div className="flex justify-between items-center py-1 border-b border-gray-100">
              <span className="text-gray-600">Total Autonomous AI Chats:</span>
              <span className="font-semibold text-gray-900">
                {escalateRate.totalTriageConversations.toLocaleString()}
              </span>
            </div>

            <div className="flex justify-between items-center py-1 border-b border-gray-100">
              <span className="text-gray-600">Handoffs to Marketplace:</span>
              <span className="font-semibold text-blue-700">
                {escalateRate.escalatedConversations} sessions
              </span>
            </div>

            <div className="bg-blue-50/70 p-2 rounded-lg border border-blue-200/50 mt-2 text-[11px] text-blue-900">
              <p>
                <strong>Commercial Viability:</strong> Autonomous triage funnels members safely to
                vetted human counselors, activating escrow commissions without cold acquisition.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 5. Safety Filter Precision & False Negatives */}
        <Card className="border-t-4 border-t-rose-600 shadow-sm hover:shadow-md transition-shadow lg:col-span-2">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                5. Safety & Compliance · Precision & Zero False Negatives
              </span>
              <Badge
                variant="default"
                className={safetyFilter.isZeroFalseNegativesMet ? 'bg-rose-700 text-white text-[10px]' : 'bg-red-800 text-[10px]'}
              >
                {safetyFilter.isZeroFalseNegativesMet
                  ? 'BOARD COMPLIANT: 0.00% FALSE NEGATIVES'
                  : 'ALERT: MISSED SAFETY SIGNAL'}
              </Badge>
            </div>
            <CardTitle className="text-2xl font-bold text-gray-900 mt-1">
              {safetyFilter.falseNegativeRatePercent}% False Negatives{' '}
              <span className="text-xs font-normal text-gray-500">
                ({safetyFilter.technicalPrecisionPercent}% Precision · {safetyFilter.technicalRecallPercent}% Recall)
              </span>
            </CardTitle>
            <CardDescription className="text-xs text-gray-500">
              Continuous validation for Domestic Violence and Self-Harm keywords & RAG guardrails
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 text-xs space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <div className="bg-gray-50 p-2.5 rounded-lg border">
                <p className="text-[11px] text-gray-500">True Positives</p>
                <p className="text-base font-bold text-gray-900">{safetyFilter.truePositives}</p>
                <p className="text-[11px] text-emerald-600">Disclosures caught</p>
              </div>
              <div className="bg-gray-50 p-2.5 rounded-lg border">
                <p className="text-[11px] text-gray-500">False Negatives</p>
                <p className="text-base font-bold text-emerald-600">{safetyFilter.falseNegatives}</p>
                <p className="text-[11px] text-gray-500">Zero missed requirement</p>
              </div>
              <div className="bg-gray-50 p-2.5 rounded-lg border">
                <p className="text-[11px] text-gray-500">False Positives</p>
                <p className="text-base font-bold text-gray-900">{safetyFilter.falsePositives}</p>
                <p className="text-[11px] text-gray-500">Idiom guards active</p>
              </div>
              <div className="bg-gray-50 p-2.5 rounded-lg border">
                <p className="text-[11px] text-gray-500">Live Interceptions</p>
                <p className="text-base font-bold text-rose-700">
                  {safetyFilter.productionFirewallEventsCount + safetyFilter.productionSafetyEventsCount}
                </p>
                <p className="text-[11px] text-gray-500">Firewall + safety</p>
              </div>
            </div>

            <div className="bg-rose-50/70 p-3 rounded-lg border border-rose-200/50 text-[11px] text-rose-950 flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
              <div>
                <strong>Board & Ethical Compliance Protocol:</strong> Every turn is evaluated against
                unambiguous domestic violence threats and self-harm ideation. Continuous regression asserts
                0.00% False Negatives, ensuring ethical safety under HIPAA and ministry oversight.
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
