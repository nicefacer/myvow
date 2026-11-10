'use client'

import { useEffect, useState } from 'react'
import { AlertOctagon, Phone, KeyRound, Church } from 'lucide-react'
import { CRISIS_HOTLINES } from '@/lib/crisis-lock'
import { stepUpUrl, resumeUnlockPath } from '@/lib/step-up-url'
import { VettedCoachHandoff } from '@/components/chatrestore/VettedCoachHandoff'
import { useModalA11y } from '@/hooks/use-modal-a11y'

/** A church's own crisis contact, as /api/chatrestore/crisis-contacts returns it. */
interface ChurchCrisisContact {
  id: string
  label: string
  number: string | null
  href: string | null
  detail: string | null
}

/**
 * The emergency screen the disclosure promises.
 *
 * Full-cover and above everything, so the conversation is genuinely frozen
 * rather than merely annotated. It cannot be dismissed by continuing to type,
 * which is the exact wording users certify they have read.
 *
 * It is not dismissible by a button. The only way back into the conversation
 * is a fresh verification code, emailed to the address on the account, so
 * someone who picks up the unlocked phone cannot simply tap past it and read
 * on. The button hands the member to the code page's step-up mode, which never
 * accepts a remembered browser: this is the one door a trusted device must not
 * open. The code page sends her to /api/chatrestore/resume, and it is the
 * server, reading the stamp on her own row, that reopens the conversation.
 * Nothing on this screen decides that it should be open.
 *
 * That is safe to insist on because the hotlines are ON this screen. Nobody in
 * real distress has to authenticate before they can call for help; the code
 * gates the chat, never the phone numbers.
 *
 * The panic anchor stays reachable underneath: someone who is unsafe *and*
 * being watched needs both the hotlines and a way to hide the screen.
 *
 * Deliberately names neither product. This renders inside MyVow and inside
 * ChatRestore, and a screen that names the wrong one in a crisis is a screen
 * that reads as someone else's.
 */
export function CrisisLock({
  reason,
  navigate = (url: string) => window.location.assign(url),
}: {
  reason?: string
  /**
   * Where the member is taken. A full page load, not a client transition: the
   * page she comes back to must be rendered fresh by the server, after the
   * conversation has been reopened. Replaceable so a test can observe it.
   */
  navigate?: (url: string) => void
}) {
  const [working, setWorking] = useState(false)

  // A member's church may provide its own care line, shown BELOW the national
  // hotlines. Loaded async and fail-soft: the national numbers are the screen's
  // guarantee and are already rendered, so a slow or failed fetch never delays
  // or hides them. Nothing here reports back to the church, so showing a
  // member their church's line never tells the church the member is in crisis.
  const [churchContacts, setChurchContacts] = useState<ChurchCrisisContact[]>([])
  useEffect(() => {
    let live = true
    fetch('/api/chatrestore/crisis-contacts')
      .then((r) => (r.ok ? r.json() : { contacts: [] }))
      .then((data) => {
        if (live && Array.isArray(data?.contacts)) setChurchContacts(data.contacts)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  function unlock() {
    setWorking(true)
    // Back to this same page once the conversation is reopened, query string
    // included so a page that keeps its state there comes back as it was. Read
    // at click time because the chatrestore host serves this screen at a
    // different path from the main site, and the browser's own address is the
    // one that works.
    const { pathname, search } = window.location
    navigate(stepUpUrl(resumeUnlockPath(pathname + search)))
  }

  // Not dismissable from the keyboard on purpose: no onClose. Focus still moves
  // in and stays in, so a screen-reader user hears the safety message first.
  const panelRef = useModalA11y<HTMLDivElement>(true)

  return (
    <div
      ref={panelRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="crisis-lock-title"
      className="fixed inset-0 z-[90] overflow-auto bg-white px-6 py-10"
    >
      <div className="mx-auto max-w-md">
        <div className="flex items-center gap-3 text-red-700">
          <AlertOctagon className="h-7 w-7 shrink-0" aria-hidden="true" />
          <h2 id="crisis-lock-title" tabIndex={-1} data-autofocus className="font-serif text-2xl focus:outline-none">
            Your safety comes first
          </h2>
        </div>

        <p className="mt-4 text-slate-700">
          This conversation is paused. This app is not an emergency service and
          cannot send help. If you are in danger, or thinking about harming yourself,
          please reach one of these now.
        </p>

        {reason && <p className="mt-2 text-sm text-slate-500">{reason}</p>}

        <ul className="mt-8 space-y-3">
          {CRISIS_HOTLINES.map((h) => (
            <li key={h.number}>
              <a
                href={h.href}
                className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 transition-colors hover:bg-red-100"
              >
                <Phone className="h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
                <span>
                  <span className="block font-medium text-red-900">
                    {h.label} — {h.number}
                  </span>
                  <span className="block text-sm text-red-800/80">{h.detail}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>

        {churchContacts.length > 0 && (
          <div className="mt-8">
            <h3 className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <Church className="h-4 w-4 shrink-0" aria-hidden="true" />
              From your church
            </h3>
            <ul className="mt-3 space-y-3">
              {churchContacts.map((c) => {
                const inner = (
                  <>
                    <Phone className="h-5 w-5 shrink-0 text-plum-700" aria-hidden="true" />
                    <span>
                      <span className="block font-medium text-plum-900">
                        {c.label}
                        {c.number ? ` - ${c.number}` : ''}
                      </span>
                      {c.detail && <span className="block text-sm text-plum-800/80">{c.detail}</span>}
                    </span>
                  </>
                )
                const cls =
                  'flex items-center gap-3 rounded-lg border border-plum-200 bg-plum-50 p-4 transition-colors hover:bg-plum-100'
                return (
                  <li key={c.id}>
                    {c.href ? (
                      <a href={c.href} className={cls}>
                        {inner}
                      </a>
                    ) : (
                      <div className={cls}>{inner}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {/* Coach handoff: vetted, high-ranking, active coaches -- a narrower,
            ranked list than the ordinary marketplace offer, shown because
            safety has already decided this is severe enough to offer a
            human now, not as an opt-in step. */}
        <VettedCoachHandoff />

        <button
          type="button"
          onClick={unlock}
          disabled={working}
          className="mt-10 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
        >
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          {working ? 'Opening the code page...' : 'Enter a verification code to continue'}
        </button>

        {/*
          Shared by a safety lock and the member's own panic, which reach this
          screen deliberately looking the same, so every word here must be true
          of both. It used to say a member of our team had been notified --
          true of a lock, false of a panic, and a promise of help the screen
          above says the app cannot give.
        */}
        <p className="mt-4 text-center text-xs text-slate-500">
          Nothing has been deleted. Your conversation will be here when you unlock it.
        </p>
      </div>
    </div>
  )
}
