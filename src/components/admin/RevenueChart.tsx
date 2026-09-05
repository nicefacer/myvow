'use client'

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'

export interface RevenuePoint {
  month: string
  amount: number
}

/**
 * Monthly ChatRestore revenue. Data is queried on the server and passed in, so
 * this component holds no fixtures of its own.
 */
export function RevenueChart({ data }: { data: RevenuePoint[] }) {
  if (data.length === 0) {
    return (
      <div className="h-[300px] flex items-center justify-center text-sm text-gray-400">
        No completed payments yet.
      </div>
    )
  }

  return (
    <div className="h-[300px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="month" stroke="#666" />
          <YAxis
            stroke="#666"
            tickFormatter={(value) => (value >= 1000 ? `$${value / 1000}k` : `$${value}`)}
          />
          <Tooltip
            formatter={(value: number) => [`$${value.toLocaleString()}`, 'Amount']}
            contentStyle={{
              backgroundColor: 'white',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
            }}
          />
          <Area type="monotone" dataKey="amount" stroke="#660033" fill="#fbe3ef" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
