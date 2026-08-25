import { AlertTriangle } from 'lucide-react'

/**
 * Honest placeholder for a screen whose backing model does not exist yet.
 *
 * Used instead of fixture data, so nobody mistakes a demo for a working
 * feature. Name the missing piece explicitly.
 */
export function NotBuiltNotice({
  feature,
  detail,
}: {
  feature: string
  detail: string
}) {
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex gap-3">
      <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
      <p className="text-sm text-amber-900 leading-relaxed">
        <strong>{feature} is not built yet.</strong> {detail}
      </p>
    </div>
  )
}
