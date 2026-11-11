'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

interface TabsProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string
  onValueChange?: (value: string) => void
  defaultValue?: string
}

const TabsContext = React.createContext<{ value?: string; onValueChange?: (v: string) => void; baseId: string }>({ baseId: '' })

const safe = (v: string) => v.replace(/[^a-zA-Z0-9_-]/g, '_')
const tabId = (base: string, v: string) => `${base}-tab-${safe(v)}`
const panelId = (base: string, v: string) => `${base}-panel-${safe(v)}`

/**
 * Tabs (WAI-ARIA APG "Tabs", automatic activation): role=tablist/tab/tabpanel
 * wired together with ids, one tab stop for the whole list, and
 * ArrowLeft/ArrowRight/Home/End move between tabs and select them.
 */
export function Tabs({ value, onValueChange, defaultValue, className, children, ...props }: TabsProps) {
  const [internalValue, setInternalValue] = React.useState(defaultValue ?? '')
  const baseId = React.useId()
  const currentValue = value ?? internalValue
  const handleChange = onValueChange ?? setInternalValue
  return (
    <TabsContext.Provider value={{ value: currentValue, onValueChange: handleChange, baseId }}>
      <div className={cn('', className)} {...props}>{children}</div>
    </TabsContext.Provider>
  )
}

export function TabsList({ className, onKeyDown, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const ref = React.useRef<HTMLDivElement | null>(null)
  // If no tab is selected yet, keep the first one reachable by Tab.
  React.useEffect(() => {
    const tabs = ref.current?.querySelectorAll<HTMLElement>('[role="tab"]')
    if (tabs && tabs.length && !Array.from(tabs).some((t) => t.tabIndex === 0)) tabs[0].tabIndex = 0
  })
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e)
    const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'))
    const i = tabs.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    let next = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % tabs.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = tabs.length - 1
    if (next < 0) return
    e.preventDefault()
    tabs[next].focus()
    tabs[next].click()
  }
  return (
    <div
      ref={ref}
      role="tablist"
      tabIndex={-1}
      className={cn(
        // Scrolls sideways on a phone instead of squeezing or overflowing the page.
        'inline-flex h-10 max-w-full items-center justify-start overflow-x-auto rounded-md bg-muted p-1 text-muted-foreground',
        className,
      )}
      onKeyDown={handleKeyDown}
      {...props}
    />
  )
}

export function TabsTrigger({ value, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { value: string }) {
  const ctx = React.useContext(TabsContext)
  const selected = ctx.value === value
  return (
    <button
      type="button"
      role="tab"
      id={tabId(ctx.baseId, value)}
      aria-selected={selected}
      aria-controls={panelId(ctx.baseId, value)}
      tabIndex={selected ? 0 : -1}
      className={cn(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'bg-background text-foreground shadow-sm',
        className
      )}
      onClick={() => ctx.onValueChange?.(value)}
      {...props}
    />
  )
}

export function TabsContent({ value, className, ...props }: React.HTMLAttributes<HTMLDivElement> & { value: string }) {
  const ctx = React.useContext(TabsContext)
  if (ctx.value !== value) return null
  return (
    <div
      role="tabpanel"
      id={panelId(ctx.baseId, value)}
      aria-labelledby={tabId(ctx.baseId, value)}
      tabIndex={0}
      className={cn('mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
      {...props}
    />
  )
}
