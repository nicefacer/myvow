'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

interface SelectProps {
  value?: string
  /** Initial value when the Select is uncontrolled (no `value` passed). */
  defaultValue?: string
  onValueChange?: (value: string) => void
  children: React.ReactNode
}

const SelectContext = React.createContext<{
  value?: string
  onValueChange?: (value: string) => void
  open: boolean
  setOpen: (v: boolean) => void
}>({ open: false, setOpen: () => {} })

export function Select({ value, defaultValue, onValueChange, children }: SelectProps) {
  const [open, setOpen] = React.useState(false)
  const [internal, setInternal] = React.useState(defaultValue)
  const controlled = value !== undefined
  const current = controlled ? value : internal
  const change = React.useCallback(
    (next: string) => {
      if (!controlled) setInternal(next)
      onValueChange?.(next)
    },
    [controlled, onValueChange]
  )
  return <SelectContext.Provider value={{ value: current, onValueChange: change, open, setOpen }}><div className="relative">{children}</div></SelectContext.Provider>
}

export function SelectTrigger({ className, children, ...props }: React.HTMLAttributes<HTMLButtonElement>) {
  const { open, setOpen } = React.useContext(SelectContext)
  return (
    <button
      type="button"
      className={cn('flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring', className)}
      onClick={() => setOpen(!open)}
      {...props}
    >
      {children}
      <svg className="h-4 w-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
    </button>
  )
}

export function SelectValue({ placeholder }: { placeholder?: string }) {
  const { value } = React.useContext(SelectContext)
  return <span>{value || placeholder}</span>
}

export function SelectContent({ children, className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const { open, setOpen } = React.useContext(SelectContext)
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
      <div className={cn('absolute z-50 mt-1 w-full rounded-md border bg-popover shadow-md max-h-60 overflow-auto', className)} {...props}>
        {children}
      </div>
    </>
  )
}

export function SelectItem({ value, children, className, ...props }: React.HTMLAttributes<HTMLDivElement> & { value: string }) {
  const ctx = React.useContext(SelectContext)
  return (
    <div
      className={cn('relative flex cursor-pointer select-none items-center rounded-sm py-1.5 px-2 text-sm hover:bg-accent', ctx.value === value && 'bg-accent', className)}
      onClick={() => { ctx.onValueChange?.(value); ctx.setOpen(false) }}
      {...props}
    >
      {children}
    </div>
  )
}
