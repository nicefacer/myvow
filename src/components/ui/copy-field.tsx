'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** Read-only value with a copy button — used for referral and invite links. */
export function CopyField({ value, label = 'Value to copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard unavailable — the value stays selectable in the input */
    }
  }

  return (
    <div className="flex gap-2">
      <input aria-label={label}
        type="text"
        readOnly
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        className="flex-1 min-w-0 text-xs bg-white border border-slate-200 rounded-md px-2 py-1.5 text-slate-500 focus:outline-none focus:ring-2 focus:ring-mv-rose/40"
      />
      <button
        type="button"
        onClick={handleCopy}
        className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 shrink-0"
      >
        {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}
