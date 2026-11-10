import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * Wraps a wide table so it scrolls sideways on a phone instead of pushing the
 * whole page wider than the screen (WCAG 1.4.10 Reflow). The wrapper is a
 * labelled, focusable region so keyboard users can scroll it with the arrow
 * keys (axe: scrollable-region-focusable).
 */
export function TableScroll({
  label = 'Table',
  className,
  children,
}: {
  label?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      role="region"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className={cn(
        'max-w-full overflow-x-auto overscroll-x-contain rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mv-plum',
        className,
      )}
    >
      {children}
    </div>
  )
}
