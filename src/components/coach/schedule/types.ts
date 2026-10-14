export type ApptStatus = 'SCHEDULED' | 'CANCELLED' | 'COMPLETED'

/** An appointment as returned over JSON by the coach schedule API. */
export type Appt = {
  id: string
  clientUserId: string | null
  clientLabel: string | null
  client?: { id: string; displayName: string | null } | null
  title: string
  startAt: string
  endAt: string
  notes: string | null
  meetingLink: string | null
  location: string | null
  status: ApptStatus
}

export type Win = { dayOfWeek: number; startMinutes: number; endMinutes: number; timezone: string }

export type TimeOff = { id: string; startAt: string; endAt: string; reason: string | null }

export type ClientOpt = { userId: string; displayName: string }

/** Who the appointment is with, for display. */
export function apptWho(a: Appt): string {
  return a.client?.displayName || a.clientLabel || a.title || 'Appointment'
}

/** Only render a link when it really is http(s); anything else is shown as plain text. */
export function safeHttpUrl(v: string | null | undefined): string | null {
  if (!v) return null
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/** Read the API's { error } message from a failed response. */
export async function apiError(res: Response, fallback: string): Promise<string> {
  try {
    const j = await res.json()
    if (j && typeof j.error === 'string' && j.error) return j.error
  } catch {
    /* fall through */
  }
  return fallback
}
