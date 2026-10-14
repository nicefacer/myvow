'use client'

import { useState } from 'react'
import { CalendarPlus, Settings2 } from 'lucide-react'
import { ScheduleCalendar } from './ScheduleCalendar'
import { DayAgenda } from './DayAgenda'
import { AvailabilityEditor } from './AvailabilityEditor'
import { AppointmentDialog } from './AppointmentDialog'
import { browserTimezone } from '@/lib/coach/schedule-tz'
import type { Appt } from './types'

/** Composes the calendar, per-day agenda, availability editor and appointment dialog. */
export function ScheduleWorkspace() {
  const [day, setDay] = useState<string | null>(null)
  const [appointments, setAppointments] = useState<Appt[]>([])
  const [timezone, setTimezone] = useState(browserTimezone())
  const [todayKey, setTodayKey] = useState<string | undefined>()
  const [refreshKey, setRefreshKey] = useState(0)
  const [showAvail, setShowAvail] = useState(false)
  const [dialog, setDialog] = useState<{ open: boolean; appt: Appt | null }>({ open: false, appt: null })

  const refresh = () => setRefreshKey((k) => k + 1)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Schedule</h1>
          <p className="mt-1 text-slate-500">Your appointments, availability and time off.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            aria-expanded={showAvail}
            onClick={() => setShowAvail((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
          >
            <Settings2 className="h-4 w-4" /> Edit availability
          </button>
          <button
            type="button"
            onClick={() => setDialog({ open: true, appt: null })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <CalendarPlus className="h-4 w-4" /> New appointment
          </button>
        </div>
      </div>

      {showAvail ? <AvailabilityEditor onChanged={refresh} /> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <ScheduleCalendar
          refreshKey={refreshKey}
          onSelectDay={setDay}
          onData={(d) => {
            setAppointments(d.appointments)
            setTimezone(d.timezone)
            setTodayKey(d.todayKey)
          }}
          onOpenAppointment={(a) => setDialog({ open: true, appt: a })}
        />
        {day ? (
          <DayAgenda
            day={day}
            appointments={appointments}
            timezone={timezone}
            todayKey={todayKey}
            onOpen={(a) => setDialog({ open: true, appt: a })}
          />
        ) : null}
      </div>

      <AppointmentDialog
        open={dialog.open}
        appointment={dialog.appt}
        timezone={timezone}
        defaultDay={day ?? undefined}
        onClose={() => setDialog({ open: false, appt: null })}
        onSaved={refresh}
      />
    </div>
  )
}
