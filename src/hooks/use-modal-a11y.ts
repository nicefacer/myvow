'use client'

import { useEffect, useRef } from 'react'

const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function focusableWithin(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false
    const style = window.getComputedStyle(el)
    return style.display !== 'none' && style.visibility !== 'hidden'
  })
}

type Options = {
  /** Called on Escape. Omit to make the dialog non-dismissable from the keyboard (e.g. a safety lock). */
  onClose?: () => void
  /** Lock page scroll behind the dialog (default true). */
  lockScroll?: boolean
}

/**
 * Behaviour every modal dialog needs (WCAG 2.1.2, 2.4.3; APG "Dialog (Modal)"):
 * focus moves into the dialog when it opens, Tab/Shift+Tab stay inside it,
 * Escape closes it, focus returns to whatever opened it, and the page behind
 * doesn't scroll on mobile. Attach the returned ref to the dialog panel.
 */
export function useModalA11y<T extends HTMLElement = HTMLDivElement>(open: boolean, { onClose, lockScroll = true }: Options = {}) {
  const ref = useRef<T | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const panel = ref.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null

    // Prefer an explicit autofocus target, else the first focusable, else the panel itself.
    const initial =
      panel?.querySelector<HTMLElement>('[data-autofocus]') ?? focusableWithin(panel)[0] ?? panel
    if (panel && !panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1')
    initial?.focus({ preventScroll: true })

    const prevOverflow = document.body.style.overflow
    if (lockScroll) document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onCloseRef.current) {
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panel) return
      const items = focusableWithin(panel)
      if (items.length === 0) {
        e.preventDefault()
        panel.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || !panel.contains(active))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)

    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (lockScroll) document.body.style.overflow = prevOverflow
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [open, lockScroll])

  return ref
}
