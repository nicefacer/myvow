'use client'

import { AlertOctagon, Phone } from 'lucide-react'
import { CRISIS_HOTLINES } from '@/lib/crisis-lock'

/**
 * The emergency screen the disclosure promises.
 *
 * Full-cover and above everything, so the conversation is genuinely frozen
 * rather than merely annotated. It cannot be dismissed by continuing to type,
 * which is the exact wording users certify they have read.
 *
 * It CAN be dismissed by one deliberate acknowledgement. A lock with no exit
 * would trap someone whose message tripped the detector by accident, and being
 * unable to reach help is its own harm in a product people open in crisis.
 *
 * The panic anchor stays reachable underneath: someone who is unsafe *and*
 * being watched needs both the hotlines and a way to hide the screen.
 */
export function CrisisLock({
  reason,
  onAcknowledge,
}: {
  reason?: string
  onAcknowledge: () => void
}) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="crisis-lock-title"
      className="fixed inset-0 z-[90] overflow-auto bg-white px-6 py-10"
    >
      <div className="mx-auto max-w-md">
        <div className="flex items-center gap-3 text-red-700">
          <AlertOctagon className="h-7 w-7 shrink-0" aria-hidden="true" />
          <h2 id="crisis-lock-title" className="font-serif text-2xl">
            Your safety comes first
          </h2>
        </div>

        <p className="mt-4 text-slate-700">
          This conversation is paused. MyVow is not an emergency service and cannot
          send help. If you are in danger, or thinking about harming yourself,
          please reach one of these now.
        </p>

        {reason && <p className="mt-2 text-sm text-slate-500">{reason}</p>}

        <ul className="mt-8 space-y-3">
          {CRISIS_HOTLINES.map((h) => (
            <li key={h.number}>
              <a
                href={h.href}
                className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 transition-colors hover:bg-red-100"
              >
                <Phone className="h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
                <span>
                  <span className="block font-medium text-red-900">
                    {h.label} — {h.number}
                  </span>
                  <span className="block text-sm text-red-800/80">{h.detail}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={onAcknowledge}
          className="mt-10 w-full rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          I am safe right now — return to the conversation
        </button>

        <p className="mt-4 text-center text-xs text-slate-400">
          A member of our team has been notified.
        </p>
      </div>
    </div>
  )
}
