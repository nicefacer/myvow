'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'
import { X } from 'lucide-react'
import { useModalA11y } from '@/hooks/use-modal-a11y'

interface DialogProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}

type Ctx = {
  open: boolean
  setOpen: (v: boolean) => void
  titleId: string
  descriptionId: string
  hasDescription: boolean
  setHasDescription: (v: boolean) => void
}

const DialogContext = React.createContext<Ctx | null>(null)

/**
 * Modal dialog. Content is role="dialog" + aria-modal, named by DialogTitle and
 * described by DialogDescription. Focus moves in on open, is trapped while
 * open, and returns to the opener on close; Escape, the close button and the
 * backdrop all close it.
 */
export function Dialog({ open = false, onOpenChange, children }: DialogProps) {
  const titleId = React.useId()
  const descriptionId = React.useId()
  const [hasDescription, setHasDescription] = React.useState(false)
  const setOpen = React.useCallback((v: boolean) => onOpenChange?.(v), [onOpenChange])
  return (
    <DialogContext.Provider value={{ open, setOpen, titleId, descriptionId, hasDescription, setHasDescription }}>
      {open ? children : React.Children.toArray(children).filter((child) => React.isValidElement(child) && child.type === DialogTrigger)}
    </DialogContext.Provider>
  )
}

export function DialogTrigger({ children, asChild }: { children: React.ReactNode; asChild?: boolean }) {
  const ctx = React.useContext(DialogContext)
  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<{ onClick?: (e: React.MouseEvent) => void }>
    return React.cloneElement(child, {
      'aria-haspopup': 'dialog',
      onClick: (e: React.MouseEvent) => {
        child.props.onClick?.(e)
        ctx?.setOpen(true)
      },
    } as Record<string, unknown>)
  }
  return (
    <button type="button" aria-haspopup="dialog" onClick={() => ctx?.setOpen(true)}>
      {children}
    </button>
  )
}

export function DialogContent({
  children,
  className,
  hideClose,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { hideClose?: boolean }) {
  const ctx = React.useContext(DialogContext)
  const close = React.useCallback(() => ctx?.setOpen(false), [ctx])
  const ref = useModalA11y<HTMLDivElement>(true, { onClose: close })
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="fixed inset-0 bg-black/50" aria-hidden="true" onClick={close} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ctx?.titleId}
        aria-describedby={ctx?.hasDescription ? ctx.descriptionId : undefined}
        className={cn(
          'relative z-50 w-full max-w-lg bg-background shadow-lg overflow-y-auto overscroll-contain',
          // Mobile: a bottom sheet that never exceeds the visible viewport; desktop: a centred card.
          'max-h-[calc(100dvh-1rem)] rounded-t-2xl pb-[env(safe-area-inset-bottom)] sm:mx-4 sm:max-h-[90dvh] sm:rounded-lg sm:pb-0',
          className,
        )}
        {...props}
      >
        {!hideClose && (
          <button
            type="button"
            onClick={close}
            aria-label="Close dialog"
            className="absolute right-2 top-2 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {children}
      </div>
    </div>
  )
}

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col space-y-1.5 p-6 pr-12', className)} {...props} />
}

export function DialogTitle({ className, children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  const ctx = React.useContext(DialogContext)
  return (
    <h2 id={ctx?.titleId} className={cn('text-lg font-semibold', className)} {...props}>
      {children}
    </h2>
  )
}

export function DialogDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  const ctx = React.useContext(DialogContext)
  const setHas = ctx?.setHasDescription
  React.useEffect(() => {
    setHas?.(true)
    return () => setHas?.(false)
  }, [setHas])
  return <p id={ctx?.descriptionId} className={cn('text-sm text-muted-foreground', className)} {...props} />
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-0 sm:space-x-2 p-6 pt-0', className)} {...props} />
}
