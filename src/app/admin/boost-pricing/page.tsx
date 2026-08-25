import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Settings, Save, Zap } from 'lucide-react'

const CONTENT_TYPES = [
  { type: 'COACH_PROFILE', label: 'Coach Profiles', currentPrice: 100, duration: 30 },
  { type: 'BLOG_POST', label: 'Blog Posts', currentPrice: 10, duration: 7 },
  { type: 'EVENT', label: 'Events', currentPrice: 25, duration: 7 },
  { type: 'PROGRAM', label: 'Programs', currentPrice: 100, duration: 30 },
  { type: 'PRODUCT', label: 'Shop Items', currentPrice: 15, duration: 7 },
]

export default function AdminBoostPricingPage() {
  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Boost Pricing Configuration</h1>
          <p className="text-gray-500 text-sm">Set the wallet/card prices for users to promote their content across the platform.</p>
        </div>
      </div>

      <Card>
        <CardHeader className="border-b bg-slate-50/50">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Zap className="w-5 h-5 text-rose-400 fill-rose-400" />
            Pricing Settings
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="space-y-6">
            {CONTENT_TYPES.map((item) => (
              <div key={item.type} className="flex flex-col md:flex-row md:items-center justify-between p-4 border border-slate-200 rounded-xl bg-white shadow-sm gap-4">
                <div className="flex-1">
                  <h3 className="font-bold text-slate-900">{item.label}</h3>
                  <p className="text-sm text-slate-500">Configure how much it costs to boost this content.</p>
                </div>
                
                <div className="flex items-center gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-500">Duration (Days)</label>
                    <input 
                      type="number" 
                      defaultValue={item.duration}
                      className="w-24 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-rose-400"
                    />
                  </div>
                  
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-500">Price ($)</label>
                    <div className="relative">
                      <span className="absolute left-3 top-2 text-slate-500">$</span>
                      <input 
                        type="number" 
                        defaultValue={item.currentPrice}
                        className="w-28 pl-7 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-rose-400"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 pt-6 border-t border-slate-200 flex justify-end">
            <button className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-6 py-2.5 rounded-lg font-medium transition-colors">
              <Save className="w-4 h-4" /> Save Pricing Configuration
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
