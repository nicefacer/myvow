'use client'

import { ChevronDown, ChevronUp } from 'lucide-react'
import {
  ALWAYS_VISIBLE,
  type CoachStorefrontSectionKind,
} from '@/lib/coach-storefront/sections'

export interface EditorSection {
  kind: CoachStorefrontSectionKind
  isVisible: boolean
  sortOrder: number
  settings: Record<string, unknown>
}

const LABELS: Record<CoachStorefrontSectionKind, string> = {
  BANNER: 'Banner',
  IDENTITY: 'Your details',
  ABOUT: 'About',
  SERVICES: 'Products',
  SESSIONS: 'Session cards',
  COURSES: 'Courses',
  CREDENTIALS: 'Trainings and credentials',
  WORK: 'Current and completed work',
  TESTIMONIALS: 'Testimonials',
  FAQ: 'FAQ',
  CONTACT_CTA: 'Contact',
}

/**
 * Kinds with no heading or text slot on the public page.
 *
 * BANNER and IDENTITY render an image and the coach's own details, not an
 * <h2> and a paragraph, so collecting a heading and body for them would
 * persist words the storefront never shows. Offering an input that silently
 * discards what a coach types is worse than offering none.
 */
const TEXTLESS = new Set<CoachStorefrontSectionKind>(['BANNER', 'IDENTITY'])

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-plum-500'

/**
 * The ordered list of every section kind. Controlled: the editor owns the
 * state and always sends the COMPLETE list in one PATCH, because the API
 * replaces the whole list and rejects one that omits BANNER or IDENTITY.
 */
export function SectionList({
  sections,
  onChange,
}: {
  sections: EditorSection[]
  onChange: (next: EditorSection[]) => void
}) {
  // Renumber every sortOrder from its index so the list is always contiguous.
  function move(index: number, delta: number) {
    const next = [...sections]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next.map((s, i) => ({ ...s, sortOrder: i })))
  }

  function patch(index: number, change: Partial<EditorSection>) {
    onChange(sections.map((s, i) => (i === index ? { ...s, ...change } : s)))
  }

  function setText(index: number, key: 'heading' | 'body', value: string) {
    const settings = { ...sections[index].settings }
    if (value) settings[key] = value
    else delete settings[key]
    patch(index, { settings })
  }

  return (
    <ol className="space-y-3">
      {sections.map((s, i) => {
        const locked = ALWAYS_VISIBLE.includes(s.kind)
        return (
          <li key={s.kind} className="rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1 text-sm font-medium text-slate-900">
                {LABELS[s.kind]}
              </span>
              <label
                className="flex items-center gap-1.5 text-xs text-slate-600"
                title={locked ? 'Always shown' : undefined}
              >
                <input
                  type="checkbox"
                  checked={s.isVisible}
                  disabled={locked}
                  title={locked ? 'Always shown' : undefined}
                  onChange={(e) => patch(i, { isVisible: e.target.checked })}
                />
                {locked ? 'Always shown' : 'Show'}
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                  aria-label={`Move ${LABELS[s.kind]} up`}
                  title="Move up"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                >
                  <ChevronUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === sections.length - 1}
                  aria-label={`Move ${LABELS[s.kind]} down`}
                  title="Move down"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>
            </div>
            {!TEXTLESS.has(s.kind) && (
              <div className="mt-3 grid gap-2">
                <input
                  type="text"
                  className={FIELD}
                  maxLength={120}
                  placeholder="Heading (optional)"
                  aria-label={`${LABELS[s.kind]} heading`}
                  value={str(s.settings.heading)}
                  onChange={(e) => setText(i, 'heading', e.target.value)}
                />
                <textarea
                  className={FIELD}
                  rows={2}
                  maxLength={4000}
                  placeholder="Text (optional)"
                  aria-label={`${LABELS[s.kind]} text`}
                  value={str(s.settings.body)}
                  onChange={(e) => setText(i, 'body', e.target.value)}
                />
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}
