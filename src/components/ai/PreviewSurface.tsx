'use client'

import { useState } from 'react'
import { Info } from 'lucide-react'

/**
 * The frame for a surface whose weight is still training.
 *
 * Three of the six workspace surfaces are in this state. The old sidebar
 * handled them by rendering a disabled item with a "Soon" pill and no page at
 * all, which was the honest choice while there was nothing to show -- a nav
 * item that 404s costs more trust than one admitting it is not ready, and this
 * product is for people already short of trust.
 *
 * A page that explains what is coming is better than both, as long as it does
 * not pretend. So these pages show the real controls, laid out as they will
 * work, with the one action that would need the model disabled and a line
 * saying why. Nothing here fakes an answer: there is no sample output, no
 * placeholder image, nothing a member could mistake for something the model
 * produced for them.
 *
 * Plain ASCII only, like the rest of this repository.
 */

export function TrainingNotice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-amber-500/20 bg-amber-500/[0.07] px-4 py-3.5">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
      <p className="text-sm leading-relaxed text-amber-100/80">{children}</p>
    </div>
  )
}

/**
 * A control panel that is laid out and inert.
 *
 * `reason` is shown on the submit control's title and announced to screen
 * readers, so the disabled state is explained wherever it is encountered
 * rather than only to someone who read the notice above it.
 */
export function PreviewComposer({
  label,
  placeholder,
  action,
  reason,
  children,
}: {
  label: string
  placeholder: string
  action: string
  reason: string
  children?: React.ReactNode
}) {
  // Typing is allowed. Someone who wants to write down what they would ask for
  // should be able to, and taking the keyboard away as well as the answer
  // makes the page feel broken rather than early.
  const [value, setValue] = useState('')

  return (
    <div className="space-y-4 rounded-2xl border border-white/10 bg-[#1f1f1f] p-4 sm:p-5">
      <div>
        <label htmlFor="preview-prompt" className="mb-1.5 block text-xs text-[#8f8f8f]">
          {label}
        </label>
        <textarea
          id="preview-prompt"
          rows={4}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          className="w-full resize-y rounded-xl border border-white/10 bg-[#2f2f2f] px-3.5 py-3 text-sm text-white placeholder:text-[#8f8f8f] focus:outline-none focus:ring-1 focus:ring-mv-rose"
        />
      </div>

      {children}

      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled
          aria-disabled="true"
          title={reason}
          className="cursor-not-allowed rounded-lg bg-white/15 px-4 py-2.5 text-sm font-medium text-[#8f8f8f]"
        >
          {action}
        </button>
        <p className="text-xs text-[#8f8f8f]">{reason}</p>
      </div>
    </div>
  )
}

/** A labelled row of inert options, so the shape of the controls is visible. */
export function PreviewOptions({
  label,
  options,
}: {
  label: string
  options: readonly string[]
}) {
  const [selected, setSelected] = useState(options[0])

  return (
    <fieldset>
      <legend className="mb-1.5 text-xs text-[#8f8f8f]">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setSelected(option)}
            aria-pressed={selected === option}
            className={`rounded-lg border px-3 py-1.5 text-xs transition ${
              selected === option
                ? 'border-mv-rose/40 bg-mv-rose/10 text-white'
                : 'border-white/10 bg-[#2f2f2f] text-[#b4b4b4] hover:border-white/20'
            }`}
          >
            {option}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** What will appear here, described rather than mocked up. */
export function PreviewOutcome({ title, points }: { title: string; points: readonly string[] }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/10 p-5">
      <h3 className="mb-3 text-sm font-medium text-white">{title}</h3>
      <ul className="space-y-2">
        {points.map((point) => (
          <li key={point} className="flex gap-2.5 text-sm leading-relaxed text-[#b4b4b4]">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-mv-rose" />
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
