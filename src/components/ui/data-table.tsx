'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

interface Column<T> {
  accessorKey?: string
  header: string | React.ReactNode
  id?: string
  cell?: (data: { row: { original: T } }) => React.ReactNode
}

interface DataTableProps<T> {
  columns: Column<T>[]
  data: T[]
  isLoading?: boolean
  loading?: boolean
  emptyState?: { title: string; description?: string; action?: { label: string; onClick: () => void } }
}

export function DataTable<T extends Record<string, any>>({ columns, data, isLoading, loading, emptyState }: DataTableProps<T>) {
  const isLoadingAny = isLoading || loading
  if (isLoadingAny) {
    return (
      <div className="border rounded-lg p-8 text-center">
        <div className="animate-pulse space-y-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 bg-gray-100 rounded" />
          ))}
        </div>
      </div>
    )
  }

  if (data.length === 0 && emptyState) {
    return (
      <div className="border rounded-lg p-12 text-center">
        <h3 className="font-semibold text-lg">{emptyState.title}</h3>
        {emptyState.description && <p className="text-gray-500 mt-1">{emptyState.description}</p>}
        {emptyState.action && (
          <button onClick={emptyState.action.onClick} className="mt-4 px-4 py-2 bg-primary text-white rounded-md hover:bg-primary/90 text-sm">
            {emptyState.action.label}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="border rounded-lg overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b bg-gray-50/50">
              {columns.map((col, i) => (
                <th key={col.id ?? col.accessorKey ?? i} className="h-12 px-4 text-left align-middle font-medium text-muted-foreground text-sm">
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b transition-colors hover:bg-muted/50">
                {columns.map((col, colIndex) => (
                  <td key={col.id ?? col.accessorKey ?? colIndex} className="p-4 align-middle text-sm">
                    {col.cell ? col.cell({ row: { original: row } }) : col.accessorKey ? row[col.accessorKey] : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
