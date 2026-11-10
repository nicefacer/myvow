'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * Lightweight accessible select (WAI-ARIA APG "Select-Only Combobox").
 *
 * The trigger is a button with role="combobox" that owns a role="listbox".
 * Keyboard: Enter/Space/ArrowDown/ArrowUp open; ArrowUp/ArrowDown/Home/End
 * move the active option; Enter/Space choose it; Escape closes; typing a letter
 * jumps to the next option starting with it. The trigger shows the chosen
 * option's label, not its raw value.
 */
interface SelectProps {
  value?: string
  /** Initial value when the Select is uncontrolled (no `value` passed). */
  defaultValue?: string
  onValueChange?: (value: string) => void
  children: React.ReactNode
}

type Ctx = {
  value?: string
  choose: (value: string) => void
  open: boolean
  setOpen: (v: boolean) => void
  active: string | undefined
  setActive: (v: string | undefined) => void
  listId: string
  triggerRef: React.MutableRefObject<HTMLButtonElement | null>
  labels: React.MutableRefObject<Map<string, string>>
  order: React.MutableRefObject<string[]>
  register: (value: string, label: string) => void
  version: number
}

const SelectContext = React.createContext<Ctx | null>(null)

function useSelect() {
  const ctx = React.useContext(SelectContext)
  if (!ctx) throw new Error('Select parts must be used inside <Select>')
  return ctx
}

const optionId = (listId: string, value: string) => `${listId}-opt-${value.replace(/[^a-zA-Z0-9_-]/g, '_')}`

export function Select({ value, defaultValue, onValueChange, children }: SelectProps) {
  const [open, setOpenState] = React.useState(false)
  const [internal, setInternal] = React.useState(defaultValue)
  const [active, setActive] = React.useState<string | undefined>(undefined)
  const [version, setVersion] = React.useState(0)
  const listId = React.useId()
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const labels = React.useRef(new Map<string, string>())
  const order = React.useRef<string[]>([])
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const controlled = value !== undefined
  const current = controlled ? value : internal

  const choose = React.useCallback(
    (next: string) => {
      if (!controlled) setInternal(next)
      onValueChange?.(next)
    },
    [controlled, onValueChange],
  )
  const setOpen = React.useCallback(
    (v: boolean) => {
      setOpenState(v)
      if (v) setActive(current ?? order.current[0])
    },
    [current],
  )
  const register = React.useCallback((v: string, label: string) => {
    if (labels.current.get(v) === label && order.current.includes(v)) return
    labels.current.set(v, label)
    if (!order.current.includes(v)) order.current.push(v)
    setVersion((n) => n + 1)
  }, [])

  React.useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpenState(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
    }
  }, [open])

  return (
    <SelectContext.Provider
      value={{ value: current, choose, open, setOpen, active, setActive, listId, triggerRef, labels, order, register, version }}
    >
      <div ref={rootRef} className="relative">
        {children}
      </div>
    </SelectContext.Provider>
  )
}

export function SelectTrigger({ className, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const ctx = useSelect()
  const { open, setOpen, active, setActive, choose, listId, triggerRef, order, labels } = ctx

  const move = (delta: number | 'first' | 'last') => {
    const list = order.current
    if (!list.length) return
    const i = active ? list.indexOf(active) : -1
    const next = delta === 'first' ? 0 : delta === 'last' ? list.length - 1 : Math.min(list.length - 1, Math.max(0, i + delta))
    setActive(list[next])
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    props.onKeyDown?.(e)
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        setOpen(true)
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        move(1)
        break
      case 'ArrowUp':
        e.preventDefault()
        move(-1)
        break
      case 'Home':
        e.preventDefault()
        move('first')
        break
      case 'End':
        e.preventDefault()
        move('last')
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (active) choose(active)
        setOpen(false)
        break
      case 'Escape':
        e.preventDefault()
        setOpen(false)
        break
      case 'Tab':
        setOpen(false)
        break
      default:
        if (e.key.length === 1 && /\S/.test(e.key)) {
          const list = order.current
          const start = active ? list.indexOf(active) + 1 : 0
          const hit = [...list.slice(start), ...list.slice(0, start)].find((v) =>
            (labels.current.get(v) ?? v).toLowerCase().startsWith(e.key.toLowerCase()),
          )
          if (hit) setActive(hit)
        }
    }
  }

  return (
    <button
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={listId}
      aria-activedescendant={open && active ? optionId(listId, active) : undefined}
      ref={triggerRef}
      className={cn(
        'flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
      {...props}
      onClick={(e) => {
        props.onClick?.(e)
        setOpen(!open)
      }}
      onKeyDown={onKeyDown}
    >
      {children}
      <svg aria-hidden="true" className="h-4 w-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
  )
}

export function SelectValue({ placeholder }: { placeholder?: string }) {
  const { value, labels } = useSelect()
  const label = value ? labels.current.get(value) ?? value : undefined
  return <span className="truncate">{label || placeholder}</span>
}

/**
 * The option list stays mounted (hidden while closed) so every option can
 * register its label — that's what lets the trigger show a label for the
 * current value before the list has ever been opened.
 */
export function SelectContent({ children, className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const { open, listId } = useSelect()
  return (
    <div
      {...props}
      id={listId}
      role="listbox"
      tabIndex={-1}
      hidden={!open}
      className={cn('absolute z-50 mt-1 w-full rounded-md border bg-popover shadow-md max-h-60 overflow-auto', className)}
    >
      {children}
    </div>
  )
}

export function SelectItem({ value, children, className, ...props }: React.HTMLAttributes<HTMLDivElement> & { value: string }) {
  const ctx = useSelect()
  const ref = React.useRef<HTMLDivElement | null>(null)
  const { register } = ctx

  React.useLayoutEffect(() => {
    register(value, ref.current?.textContent?.trim() || value)
  }, [register, value, children])

  const selected = ctx.value === value
  const isActive = ctx.open && ctx.active === value

  React.useEffect(() => {
    if (isActive) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [isActive])

  return (
    // Keyboard selection happens on the trigger via aria-activedescendant; this
    // click handler is the pointer path.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <div
      ref={ref}
      id={optionId(ctx.listId, value)}
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      className={cn(
        'relative flex cursor-pointer select-none items-center rounded-sm py-2 px-2 text-sm hover:bg-accent',
        (selected || isActive) && 'bg-accent',
        isActive && 'outline outline-2 -outline-offset-2 outline-ring',
        className,
      )}
      {...props}
      onMouseEnter={() => ctx.setActive(value)}
      onClick={() => {
        ctx.choose(value)
        ctx.setOpen(false)
        ctx.triggerRef.current?.focus()
      }}
    >
      {children}
    </div>
  )
}
