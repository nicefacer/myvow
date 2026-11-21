import Link from 'next/link'
import { AlertTriangle, Info, Lightbulb, ShieldAlert } from 'lucide-react'
import type { HelpBlock } from '@/lib/help/types'
import { cn } from '@/lib/utils'

/**
 * Renders the two inline marks the help content allows: **bold** and
 * [label](href). Anything else is printed as text, so content can never inject
 * markup.
 */
export function InlineText({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  const pattern = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  let match: RegExpExecArray | null
  let key = 0
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    if (match[1] !== undefined) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {match[1]}
        </strong>
      )
    } else {
      const href = match[3]
      const label = match[2]
      const internal = href.startsWith('/') || href.startsWith('#')
      parts.push(
        internal ? (
          <Link key={key++} href={href} className="font-medium text-plum-800 underline underline-offset-2 hover:text-plum-900">
            {label}
          </Link>
        ) : (
          <a
            key={key++}
            href={href}
            className="font-medium text-plum-800 underline underline-offset-2 hover:text-plum-900"
            {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            {label}
          </a>
        )
      )
    }
    last = pattern.lastIndex
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}

const NOTE_STYLE = {
  info: { icon: Info, box: 'border-sky-200 bg-sky-50 text-sky-950', label: 'Note' },
  tip: { icon: Lightbulb, box: 'border-emerald-200 bg-emerald-50 text-emerald-950', label: 'Tip' },
  warning: { icon: AlertTriangle, box: 'border-amber-300 bg-amber-50 text-amber-950', label: 'Important' },
  safety: { icon: ShieldAlert, box: 'border-rose-300 bg-rose-50 text-rose-950', label: 'Your safety' },
} as const

export function ArticleBody({ blocks }: { blocks: HelpBlock[] }) {
  return (
    <div className="space-y-5 text-[15px] leading-7 text-slate-700">
      {blocks.map((block, i) => {
        switch (block.type) {
          case 'p':
            return (
              <p key={i}>
                <InlineText text={block.text} />
              </p>
            )
          case 'h':
            return (
              <h2 key={i} className="pt-3 font-serif text-xl font-semibold text-slate-900">
                {block.text}
              </h2>
            )
          case 'steps':
            return (
              <ol key={i} className="space-y-3">
                {block.items.map((item, n) => (
                  <li key={n} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-800 text-sm font-semibold text-white"
                    >
                      {n + 1}
                    </span>
                    <span className="pt-0.5">
                      <span className="sr-only">Step {n + 1}: </span>
                      <InlineText text={item} />
                    </span>
                  </li>
                ))}
              </ol>
            )
          case 'list':
            return (
              <ul key={i} className="list-disc space-y-2 pl-6 marker:text-plum-700">
                {block.items.map((item, n) => (
                  <li key={n}>
                    <InlineText text={item} />
                  </li>
                ))}
              </ul>
            )
          case 'note': {
            const style = NOTE_STYLE[block.tone]
            const Icon = style.icon
            return (
              <div key={i} role="note" className={cn('flex gap-3 rounded-xl border p-4 text-sm leading-6', style.box)}>
                <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <p>
                  <span className="font-semibold">{style.label}: </span>
                  <InlineText text={block.text} />
                </p>
              </div>
            )
          }
          case 'table':
            return (
              <div key={i} className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-900">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-semibold">{block.head[0]}</th>
                      <th scope="col" className="px-4 py-3 font-semibold">{block.head[1]}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {block.rows.map(([term, detail], n) => (
                      <tr key={n} className="align-top">
                        <th scope="row" className="px-4 py-3 font-medium text-slate-900 sm:w-1/3">
                          <InlineText text={term} />
                        </th>
                        <td className="px-4 py-3">
                          <InlineText text={detail} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
        }
      })}
    </div>
  )
}
