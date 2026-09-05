'use client'

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from 'recharts'

const data = [
  { year: 'Year 1', subs: 5000,   arr: 1.2,  label: '5K subs · $1.2M ARR' },
  { year: 'Year 2', subs: 18000,  arr: 4.3,  label: '18K subs · $4.3M ARR' },
  { year: 'Year 3', subs: 45000,  arr: 10.8, label: '45K subs · $10.8M ARR' },
  { year: 'Year 4', subs: 90000,  arr: 21.6, label: '90K subs · $21.6M ARR' },
  { year: 'Year 5', subs: 150000, arr: 36.0, label: '150K subs · $36M ARR' },
]

const shades = ['#E5C68A', '#D6B267', '#C79A3A', '#A87F26', '#8A6516']

export function GrowthChart() {
  return (
    <div className="w-full h-72 sm:h-80 md:h-96">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 20, right: 8, bottom: 8, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#0F1E3D22" vertical={false} />
          <XAxis dataKey="year" tick={{ fill: '#0F1E3D', fontSize: 12 }} axisLine={{ stroke: '#0F1E3D33' }} tickLine={false} />
          <YAxis
            tick={{ fill: '#0F1E3D', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `$${v}M`}
            width={44}
          />
          <Tooltip
            contentStyle={{
              background: '#0F1E3D',
              border: 'none',
              borderRadius: 10,
              color: '#F7F1E5',
              fontSize: 13,
            }}
            cursor={{ fill: 'rgba(199,154,58,0.08)' }}
            formatter={(_v, _n, item: any) => [item?.payload?.label, 'Projection']}
          />
          <Bar dataKey="arr" radius={[8, 8, 0, 0]}>
            {data.map((_, i) => (
              <Cell key={i} fill={shades[i]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
