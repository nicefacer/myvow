'use client'

import { useToast } from '@/components/ui/use-toast'
import { cn } from '@/lib/utils'
import { X } from 'lucide-react'

/**
 * Toasts live in a polite live region so screen readers announce them
 * (destructive ones assertively). On phones the stack spans the screen with a
 * gutter and sits above the bottom tab bar; on larger screens it is a fixed
 * column in the corner.
 */
export function Toaster() {
  const { toasts, dismiss } = useToast()

  return (
    <div
      role="region"
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[100] flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-full sm:max-w-sm"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.variant === 'destructive' ? 'alert' : 'status'}
          aria-live={t.variant === 'destructive' ? 'assertive' : 'polite'}
          aria-atomic="true"
          className={cn(
            'pointer-events-auto rounded-lg border bg-background p-4 shadow-lg animate-fade-in-up',
            t.variant === 'destructive' && 'border-destructive bg-destructive text-destructive-foreground'
          )}
        >
          <div className="flex justify-between items-start gap-2">
            <div className="min-w-0">
              {t.title && <p className="font-semibold text-sm">{t.title}</p>}
              {t.description && <p className="text-sm opacity-90 mt-1">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="-m-2 shrink-0 rounded p-2 opacity-70 hover:opacity-100 focus-visible:opacity-100"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
