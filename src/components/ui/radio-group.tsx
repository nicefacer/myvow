'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

interface RadioGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string
  onValueChange?: (value: string) => void
}

const RadioGroupContext = React.createContext<{ value?: string; onValueChange?: (v: string) => void }>({})

export function RadioGroup({ value, onValueChange, className, ...props }: RadioGroupProps) {
  return (
    <RadioGroupContext.Provider value={{ value, onValueChange }}>
      <div className={cn('grid gap-2', className)} role="radiogroup" {...props} />
    </RadioGroupContext.Provider>
  )
}

export function RadioGroupItem({ value, className, ...props }: React.HTMLAttributes<HTMLButtonElement> & { value: string }) {
  const ctx = React.useContext(RadioGroupContext)
  const checked = ctx.value === value
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      className={cn(
        'aspect-square h-4 w-4 rounded-full border border-primary text-primary ring-offset-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
      onClick={() => ctx.onValueChange?.(value)}
      {...props}
    >
      {checked && (
        <span className="flex items-center justify-center">
          <span className="h-2.5 w-2.5 rounded-full bg-current" />
        </span>
      )}
    </button>
  )
}
