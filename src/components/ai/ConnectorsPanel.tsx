'use client'

import { useState } from 'react'
import { Loader2, Lock, Plug } from 'lucide-react'
import { CONNECTOR_KIND_LABEL, type ConnectorKind } from '@/lib/chatrestore/connectors'

/**
 * Connectors -- what the model is allowed to reach.
 *
 * Every row states its reach in plain words before its switch, because the
 * decision a member is making here is a permission and "integrates with your
 * calendar" is not enough to make it on. The two safety-floor rows render on
 * and locked: crisis escalation is never behind a paywall and never behind a
 * toggle either, and a switch that can turn off the route to a human is a
 * switch that gets found by the wrong person on the wrong evening.
 *
 * The server refuses a write to a locked or unavailable key regardless of what
 * this component renders (src/app/api/chatrestore/connectors/route.ts); the
 * disabled state here is the explanation, not the enforcement.
 *
 * Plain ASCII only, like the rest of this repository.
 */

export interface ConnectorRow {
  key: string
  name: string
  kind: ConnectorKind
  summary: string
  reach: string
  availability: 'available' | 'coming'
  mandatory: boolean
  enabled: boolean
  connectedAt: string | null
}

const KIND_STYLE: Record<ConnectorKind, string> = {
  tool: 'bg-sky-500/15 text-sky-300',
  mcp: 'bg-violet-500/15 text-violet-300',
  data: 'bg-amber-500/15 text-amber-300',
  escalation: 'bg-emerald-500/15 text-emerald-300',
}

export function ConnectorsPanel({ initial }: { initial: ConnectorRow[] }) {
  const [rows, setRows] = useState(initial)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const toggle = async (row: ConnectorRow) => {
    setError(null)
    setPending(row.key)
    const next = !row.enabled
    try {
      const res = await fetch('/api/chatrestore/connectors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: row.key, enabled: next }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'We could not change that.')
        return
      }
      setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, enabled: next } : r)))
    } catch {
      setError('We could not reach the server.')
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <ul className="space-y-3">
        {rows.map((row) => {
          const locked = row.mandatory || row.availability === 'coming'
          return (
            <li
              key={row.key}
              className="rounded-2xl border border-white/10 bg-[#1f1f1f] p-4 sm:p-5"
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5">
                  <Plug className="h-4 w-4 text-mv-rose" />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-medium text-white">{row.name}</h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
                        KIND_STYLE[row.kind]
                      }`}
                    >
                      {CONNECTOR_KIND_LABEL[row.kind]}
                    </span>
                    {row.availability === 'coming' && (
                      <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] uppercase tracking-wide text-[#8f8f8f]">
                        Soon
                      </span>
                    )}
                    {row.mandatory && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-emerald-300">
                        <Lock className="h-2.5 w-2.5" /> Always on
                      </span>
                    )}
                  </div>

                  <p className="mt-1.5 text-sm text-[#b4b4b4]">{row.summary}</p>

                  {/* The reach, before the switch and in full. */}
                  <p className="mt-2.5 rounded-xl bg-white/[0.03] px-3 py-2.5 text-xs leading-relaxed text-[#8f8f8f]">
                    {row.reach}
                  </p>
                </div>

                <div className="shrink-0 pt-0.5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={row.enabled}
                    aria-label={`${row.name}: ${row.enabled ? 'on' : 'off'}`}
                    disabled={locked || pending === row.key}
                    onClick={() => toggle(row)}
                    title={
                      row.mandatory
                        ? 'Part of the safety floor. This stays on.'
                        : row.availability === 'coming'
                          ? 'Not available yet.'
                          : undefined
                    }
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
                      row.enabled ? 'bg-emerald-500/70' : 'bg-white/15'
                    } ${locked ? 'cursor-not-allowed opacity-60' : 'hover:brightness-110'}`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                        row.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                    {pending === row.key && (
                      <Loader2 className="absolute -right-6 h-4 w-4 animate-spin text-[#8f8f8f]" />
                    )}
                  </button>
                </div>
              </div>
            </li>
          )
        })}
      </ul>

      <p className="text-xs leading-relaxed text-[#8f8f8f]">
        An MCP server brings its own set of tools, so connecting one grants more than a single tool
        does. You will be shown the tool list a server advertises, and asked to confirm it, before
        any turn can call one.
      </p>
    </div>
  )
}
