import { Globe, MapPin, CalendarDays, Clock } from 'lucide-react'
import { formatCents } from '@/lib/listings/input'
import type { DirectoryProgram } from '@/lib/listings/directory'

const MODE_LABEL: Record<string, string> = { ONLINE: 'Online', IN_PERSON: 'In person', HYBRID: 'Online and in person' }

/**
 * The published program directory (Slice 25c), rendered the same on the public
 * /programs page and inside the coach dashboard. A listing's website is shown
 * as text, never as a clickable or unfurled link, per the owner's link policy
 * for member-supplied content.
 */
export function ProgramDirectory({ programs, emptyText }: { programs: DirectoryProgram[]; emptyText?: string }) {
  if (programs.length === 0) {
    return <p className="py-6 text-sm text-slate-500">{emptyText ?? 'No community programs are listed yet.'}</p>
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {programs.map((p) => (
        <article key={p.id} id={p.slug} className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {p.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- member-supplied https image
            <img src={p.imageUrl} alt="" className="h-40 w-full object-cover" loading="lazy" />
          )}
          <div className="flex flex-1 flex-col gap-2 p-5">
            <div className="flex flex-wrap items-center gap-2">
              {p.featured && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Featured</span>}
              {p.category && <span className="rounded-full bg-plum-50 px-2 py-0.5 text-xs text-plum-800">{p.category}</span>}
              <span className="ml-auto text-sm font-semibold text-slate-900">
                {p.isFree ? 'Free' : formatCents(p.priceCents, p.currency)}
              </span>
            </div>
            <h3 className="text-lg font-semibold text-slate-900">{p.title}</h3>
            <p className="line-clamp-4 text-sm text-slate-600">{p.description}</p>
            <ul className="mt-1 space-y-1 text-xs text-slate-500">
              {p.deliveryMode && (
                <li className="flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5" /> {MODE_LABEL[p.deliveryMode] ?? p.deliveryMode}
                </li>
              )}
              {p.location && (
                <li className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" /> {p.location}
                </li>
              )}
              {p.scheduleText && (
                <li className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" /> {p.scheduleText}
                </li>
              )}
              {p.startDate && (
                <li className="flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5" /> Starts {new Date(p.startDate).toLocaleDateString()}
                </li>
              )}
            </ul>
            {(p.website || p.contactInfo) && (
              <div className="mt-auto pt-3 text-sm">
                {p.website && (
                  <p className="break-all text-slate-600">
                    Website: <span className="font-medium text-slate-800">{p.website.replace(/^https:\/\//i, '')}</span>
                  </p>
                )}
                {p.contactInfo && <p className="mt-1 text-slate-600">{p.contactInfo}</p>}
              </div>
            )}
          </div>
        </article>
      ))}
    </div>
  )
}
