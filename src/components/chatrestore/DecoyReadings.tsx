/**
 * The screen the panic control swaps to.
 *
 * Deliberately unremarkable: a parish calendar is the least interesting thing
 * that could be on a phone, which is the entire point. Nothing here hints that
 * another view exists.
 *
 * Rendered as a full-cover fixed layer rather than a modal, because a modal is
 * dismissible and this must not be.
 */
export function DecoyReadings() {
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  return (
    <div className="fixed inset-0 z-[100] overflow-auto bg-white p-8 text-slate-800">
      <div className="mx-auto max-w-2xl">
        <h1 className="font-serif text-2xl text-slate-900">
          Daily Readings &amp; Community Calendar
        </h1>
        <p className="mt-1 text-sm text-slate-500">{today}</p>

        <ul className="mt-8 space-y-4 text-sm">
          <li className="border-b border-slate-100 pb-4">
            <span className="font-medium">Morning Devotional</span>
            <p className="mt-1 text-slate-600">&ldquo;Walking in Faith and Patience&rdquo;</p>
          </li>
          <li className="border-b border-slate-100 pb-4">
            <span className="font-medium">Upcoming Church Events</span>
            <p className="mt-1 text-slate-600">Autumn Fellowship Picnic — Saturday</p>
          </li>
          <li className="border-b border-slate-100 pb-4">
            <span className="font-medium">Parish Announcements</span>
            <p className="mt-1 text-slate-600">Office hours: weekdays, 9am to 4pm</p>
          </li>
        </ul>
      </div>
    </div>
  )
}
