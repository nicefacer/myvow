'use client'

import { useState, type ReactNode } from 'react'
import { ListingStudio } from '@/components/listings/ListingStudio'
import type { ListingKind } from '@/components/listings/ListingForm'

/**
 * The coach's Programs / Events page body (Slice 25c): what is live on MyVow's
 * public page, and her own listings with the tools to create, edit and post
 * them. The directory is rendered on the server and passed in.
 */
export function ListingWorkspace({ kind, directory }: { kind: ListingKind; directory: ReactNode }) {
  const [tab, setTab] = useState<'mine' | 'live'>('mine')
  const noun = kind === 'EVENT' ? 'Events' : 'Programs'
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{noun}</h1>
        <p className="mt-1 text-sm text-slate-500">
          Create your {noun.toLowerCase()} here. Once an admin approves one it is listed on MyVow&rsquo;s public{' '}
          {noun.toLowerCase()} page.
        </p>
      </div>
      <div role="tablist" aria-label={noun} className="flex w-fit gap-1 rounded-xl bg-slate-100 p-1">
        {(
          [
            ['mine', `My ${noun.toLowerCase()}`],
            ['live', 'On MyVow now'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium ${tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div hidden={tab !== 'mine'}>
        <ListingStudio kind={kind} />
      </div>
      <div hidden={tab !== 'live'}>{directory}</div>
    </div>
  )
}
