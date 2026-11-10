'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * Minimal accessible menu button (WAI-ARIA APG "Menu Button" pattern).
 *
 * Trigger: a real button (or the child, with `asChild`) carrying
 * aria-haspopup / aria-expanded / aria-controls. Enter, Space or ArrowDown
 * opens the menu and moves focus to the first item; ArrowUp opens on the last.
 * Content: role="menu"; ArrowUp/ArrowDown/Home/End move between items, Escape
 * and Tab close it, and focus goes back to the trigger when it closes from the
 * keyboard. Clicking outside closes it.
 */
type Ctx = {
  open: boolean
  setOpen: (v: boolean) => void
  menuId: string
  triggerRef: React.MutableRefObject<HTMLElement | null>
  contentRef: React.MutableRefObject<HTMLDivElement | null>
  focusOnOpen: React.MutableRefObject<'first' | 'last' | null>
}

const DropdownMenuContext = React.createContext<Ctx | null>(null)

function useMenu() {
  const ctx = React.useContext(DropdownMenuContext)
  if (!ctx) throw new Error('DropdownMenu parts must be used inside <DropdownMenu>')
  return ctx
}

function menuItems(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return Array.from(root.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])'))
}

export function DropdownMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpenState] = React.useState(false)
  const menuId = React.useId()
  const triggerRef = React.useRef<HTMLElement | null>(null)
  const contentRef = React.useRef<HTMLDivElement | null>(null)
  const focusOnOpen = React.useRef<'first' | 'last' | null>(null)
  const setOpen = React.useCallback((v: boolean) => setOpenState(v), [])

  React.useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node
      if (contentRef.current?.contains(t) || triggerRef.current?.contains(t)) return
      setOpenState(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpenState(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <DropdownMenuContext.Provider value={{ open, setOpen, menuId, triggerRef, contentRef, focusOnOpen }}>
      <div className="relative inline-block">{children}</div>
    </DropdownMenuContext.Provider>
  )
}

export function DropdownMenuTrigger({
  children,
  asChild,
  className,
  ...props
}: { children: React.ReactNode; asChild?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { open, setOpen, menuId, triggerRef, focusOnOpen } = useMenu()

  const triggerProps = {
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      props.onClick?.(e as React.MouseEvent<HTMLButtonElement>)
      setOpen(!open)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      props.onKeyDown?.(e as React.KeyboardEvent<HTMLButtonElement>)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        focusOnOpen.current = e.key === 'ArrowDown' ? 'first' : 'last'
        setOpen(true)
      } else if (e.key === 'Enter' || e.key === ' ') {
        focusOnOpen.current = 'first'
      }
    },
  }

  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<Record<string, unknown>>
    return React.cloneElement(child, {
      ...triggerProps,
      ref: (node: HTMLElement | null) => {
        triggerRef.current = node
      },
    })
  }

  return (
    <button
      type="button"
      {...props}
      {...triggerProps}
      ref={(node) => {
        triggerRef.current = node
      }}
      className={className}
    >
      {children}
    </button>
  )
}

export function DropdownMenuContent({
  children,
  className,
  align = 'end',
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { align?: 'start' | 'end' }) {
  const { open, setOpen, menuId, triggerRef, contentRef, focusOnOpen } = useMenu()

  React.useEffect(() => {
    if (!open) return
    const items = menuItems(contentRef.current)
    const target = focusOnOpen.current === 'last' ? items[items.length - 1] : focusOnOpen.current === 'first' ? items[0] : null
    focusOnOpen.current = null
    target?.focus()
  }, [open, contentRef, focusOnOpen])

  if (!open) return null

  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = menuItems(contentRef.current)
    const i = items.indexOf(document.activeElement as HTMLElement)
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        items[(i + 1) % items.length]?.focus()
        break
      case 'ArrowUp':
        e.preventDefault()
        items[(i - 1 + items.length) % items.length]?.focus()
        break
      case 'Home':
        e.preventDefault()
        items[0]?.focus()
        break
      case 'End':
        e.preventDefault()
        items[items.length - 1]?.focus()
        break
      case 'Escape':
        e.preventDefault()
        close(true)
        break
      case 'Tab':
        close(false)
        break
    }
    props.onKeyDown?.(e)
  }

  return (
    <div
      {...props}
      id={menuId}
      ref={contentRef}
      role="menu"
      tabIndex={-1}
      aria-orientation="vertical"
      onKeyDown={onKeyDown}
      className={cn(
        'absolute z-50 mt-1 min-w-[8rem] max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
        align === 'end' ? 'right-0' : 'left-0',
        className,
      )}
    >
      {children}
    </div>
  )
}

const itemClass =
  'relative flex w-full cursor-pointer select-none items-center rounded-sm px-2 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none'

/**
 * A menu item. With `asChild`, the single child (usually a <Link>) becomes the
 * menu item itself, so navigation stays a real link and there's no link nested
 * inside a clickable wrapper.
 */
export function DropdownMenuItem({
  className,
  asChild,
  children,
  onClick,
  ...props
}: React.HTMLAttributes<HTMLElement> & { asChild?: boolean }) {
  const { setOpen, triggerRef } = useMenu()
  const activate = (e: React.MouseEvent<HTMLElement>) => {
    onClick?.(e)
    setOpen(false)
    triggerRef.current?.focus()
  }

  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<{ className?: string; onClick?: (e: React.MouseEvent<HTMLElement>) => void }>
    return React.cloneElement(child, {
      ...props,
      role: 'menuitem',
      tabIndex: -1,
      className: cn(itemClass, className, child.props.className),
      onClick: (e: React.MouseEvent<HTMLElement>) => {
        child.props.onClick?.(e)
        activate(e)
      },
    } as Record<string, unknown>)
  }

  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={cn(itemClass, className)}
      onClick={activate}
      {...(props as React.ButtonHTMLAttributes<HTMLButtonElement>)}
    >
      {children}
    </button>
  )
}

export function DropdownMenuSeparator({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div role="separator" className={cn('-mx-1 my-1 h-px bg-muted', className)} {...props} />
}
