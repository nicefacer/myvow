'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

interface RadioGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string
  onValueChange?: (value: string) => void
}

const RadioGroupContext = React.createContext<{ value?: string; onValueChange?: (v: string) => void }>({})

/**
 * Radio group (WAI-ARIA APG): one tab stop for the group (the checked item, or
 * the first when none is), arrow keys move and select.
 */
export function RadioGroup({ value, onValueChange, className, onKeyDown, ...props }: RadioGroupProps) {
  const ref = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => {
    const items = ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')
    if (items && items.length && !Array.from(items).some((t) => t.tabIndex === 0)) items[0].tabIndex = 0
  })
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e)
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not([disabled])'))
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    const delta = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!delta) return
    e.preventDefault()
    const next = items[(i + delta + items.length) % items.length]
    next.focus()
    next.click()
  }
  return (
    <RadioGroupContext.Provider value={{ value, onValueChange }}>
      <div ref={ref} className={cn('grid gap-2', className)} role="radiogroup" tabIndex={-1} onKeyDown={handleKeyDown} {...props} />
    </RadioGroupContext.Provider>
  )
}

export function RadioGroupItem({ value, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { value: string }) {
  const ctx = React.useContext(RadioGroupContext)
  const checked = ctx.value === value
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      tabIndex={checked ? 0 : -1}
      className={cn(
        'aspect-square h-4 w-4 rounded-full border border-primary text-primary ring-offset-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
      onClick={() => ctx.onValueChange?.(value)}
      {...props}
    >
      {checked && (
        <span className="flex items-center justify-center" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-current" />
        </span>
      )}
    </button>
  )
}
