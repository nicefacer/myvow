import { calculateMissionCriticalMetrics } from '@/lib/analytics/mission-critical-metrics'
import { MissionCriticalDashboard } from '@/components/admin/MissionCriticalDashboard'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Download, FileSpreadsheet, ShieldAlert, Sparkles } from 'lucide-react'
import { PLAN_PRICE } from '@/lib/pricing'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Mission-Critical Metrics | Admin | MyVow',
  description: 'Fundraising control, operational retention, unit economics, and safety precision.',
}

export default async function MissionCriticalMetricsPage() {
  const initialMetrics = await calculateMissionCriticalMetrics({
    startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
    endDate: new Date(),
  })

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-gray-900">
            Mission-Critical Metrics
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Executive fundraising control, B2B2C church distribution economics, and board safety compliance.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="gap-2 text-xs">
            <Download className="h-3.5 w-3.5" />
            Export Investor Brief
          </Button>
        </div>
      </div>

      {/* The 5 Key Metrics Dashboard */}
      <MissionCriticalDashboard initialData={initialMetrics} />

      {/* Deep-Dive Operational Analysis */}
      <div className="grid lg:grid-cols-2 gap-6 pt-4">
        {/* Metric 1 & 3: Commercial & Unit Economics Deep Dive */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold text-gray-900">
              Commercial Engine: ARPU & CAC:LTV Ratio Dynamics
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-gray-600">
            <p>
              <strong>ARPU Architecture:</strong> Blends monthly recurring subscriptions across three tiers
              (Free, Covenant Stander at {PLAN_PRICE.STANDER}/mo, and Miracle Mirror at {PLAN_PRICE.MIRACLE}/mo) with transaction commissions
              (17% platform fee minor units on escrow bookings).
            </p>
            <p>
              <strong>B2B2C Church Distribution:</strong> Distributing directly into congregation marriage
              ministries enables CAC to remain exceptionally low (~$8.00 per member vs. ~$45.00 standard D2C ads),
              yielding an outstanding target CAC-to-LTV ratio of <strong>1:5 or higher</strong>.
            </p>
            <div className="bg-gray-50 p-3 rounded-lg border text-xs">
              <span className="font-semibold text-gray-700">Investor Takeaway:</span> Every church onboarded
              compounds high-retention users with near-zero marginal acquisition cost, driving gross margins above 82%.
            </div>
          </CardContent>
        </Card>

        {/* Metric 2, 4 & 5: Retention, Triage Escalation & Board Safety */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold text-gray-900">
              Retention, Triage Escalation & Board Safety
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-gray-600">
            <p>
              <strong>Church Retention Benchmark:</strong> Church churn is tracked and alerted to stay below
              <strong> 2% annually</strong>. Church partnerships represent durable multi-year institutional
              anchors with high switching costs.
            </p>
            <p>
              <strong>Marketplace Escalation Viability:</strong> Autonomous triage handles 24/7 crisis de-escalation,
              while programmatically detecting help-seeking disclosures to route couples into paid counseling sessions
              with vetted Christian counselors.
            </p>
            <div className="bg-rose-50 p-3 rounded-lg border border-rose-200 text-xs text-rose-950">
              <span className="font-semibold text-rose-800">Board Safety Standard:</span> Zero-tolerance policy
              for false negatives on domestic violence and self-harm keywords ensures instant hotline deployment and
              counselor alert without stalling the clinical boundary.
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
