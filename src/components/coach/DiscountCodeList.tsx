'use client'

import { useState } from 'react'

interface CodeRow {
  id: string
  code: string
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT'
  discountValue: number
  currency: string | null
  maxRedemptions: number
  currentRedemptions: number
  isActive: boolean
  isSingleUse: boolean
  validUntil: string
  note: string | null
}

/** Renders a code's value in the units it is actually stored in. */
function formatValue(row: CodeRow): string {
  return row.discountType === 'PERCENTAGE'
    ? `${(row.discountValue / 100).toFixed(row.discountValue % 100 === 0 ? 0 : 2)}% off`
    : `${row.currency ?? ''} ${(row.discountValue / 100).toFixed(2)} off`
}

export function DiscountCodeList({ initial }: { initial: CodeRow[] }) {
  const [rows, setRows] = useState(initial)
  const [busy, setBusy] = useState<string | null>(null)

  async function toggle(row: CodeRow) {
    setBusy(row.id)
    try {
      const res = await fetch(`/api/counselor/discount-codes/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !row.isActive }),
      })
      if (res.ok) {
        setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, isActive: !r.isActive } : r)))
      }
    } finally {
      setBusy(null)
    }
  }

  if (rows.length === 0) {
    return (
      <p className="mt-3 text-sm text-slate-500">
        No codes yet. Create one to run a promotion, or generate a private code for a single
        family.
      </p>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-slate-500">
            <th className="py-2">Code</th>
            <th>Value</th>
            <th>Used</th>
            <th>Expires</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b">
              <td className="py-2 font-mono">
                {row.code}
                {row.isSingleUse && (
                  <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                    private
                  </span>
                )}
                {row.note && <p className="font-sans text-xs text-slate-500">{row.note}</p>}
              </td>
              <td>{formatValue(row)}</td>
              <td>
                {row.currentRedemptions} / {row.maxRedemptions}
              </td>
              <td>{new Date(row.validUntil).toLocaleDateString()}</td>
              <td>
                <span className={row.isActive ? 'text-green-700' : 'text-slate-400'}>
                  {row.isActive ? 'Active' : 'Off'}
                </span>
              </td>
              <td className="text-right">
                <button
                  type="button"
                  onClick={() => toggle(row)}
                  disabled={busy === row.id}
                  className="text-xs underline disabled:opacity-40"
                >
                  {row.isActive ? 'Turn off' : 'Turn on'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
