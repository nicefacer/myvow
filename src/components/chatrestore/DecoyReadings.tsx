'use client'

import React, { useState } from 'react'
import { BookOpen, Calendar, BookMarked, Search, CheckCircle2 } from 'lucide-react'

interface ScripturePassage {
  ref: string
  title: string
  verses: { num: number; text: string }[]
}

const PASSAGES: Record<string, ScripturePassage> = {
  'psalm-23': {
    ref: 'Psalm 23:1-6',
    title: 'The Lord is My Shepherd',
    verses: [
      { num: 1, text: 'The Lord is my shepherd; I shall not want.' },
      { num: 2, text: 'He maketh me to lie down in green pastures: he leadeth me beside the still waters.' },
      { num: 3, text: 'He restoreth my soul: he leadeth me in the paths of righteousness for his name\'s sake.' },
      { num: 4, text: 'Yea, though I walk through the valley of the shadow of death, I will fear no evil: for thou art with me; thy rod and thy staff they comfort me.' },
      { num: 5, text: 'Thou preparest a table before me in the presence of mine enemies: thou anointest my head with oil; my cup runneth over.' },
      { num: 6, text: 'Surely goodness and mercy shall follow me all the days of my life: and I will dwell in the house of the Lord for ever.' },
    ],
  },
  'proverbs-3': {
    ref: 'Proverbs 3:5-8',
    title: 'Trust in the Lord with All Thine Heart',
    verses: [
      { num: 5, text: 'Trust in the Lord with all thine heart; and lean not unto thine own understanding.' },
      { num: 6, text: 'In all thy ways acknowledge him, and he shall direct thy paths.' },
      { num: 7, text: 'Be not wise in thine own eyes: fear the Lord, and depart from evil.' },
      { num: 8, text: 'It shall be health to thy navel, and marrow to thy bones.' },
    ],
  },
  '1-corinthians-13': {
    ref: '1 Corinthians 13:4-7',
    title: 'The Excellence of Charity',
    verses: [
      { num: 4, text: 'Charity suffereth long, and is kind; charity envieth not; charity vaunteth not itself, is not puffed up,' },
      { num: 5, text: 'Doth not behave itself unseemly, seeketh not her own, is not easily provoked, thinketh no evil;' },
      { num: 6, text: 'Rejoiceth not in iniquity, but rejoiceth in the truth;' },
      { num: 7, text: 'Beareth all things, believeth all things, hopeth all things, endureth all things.' },
    ],
  },
}

const CALENDAR_EVENTS = [
  {
    day: 'Wednesday',
    time: '6:30 PM',
    title: 'Midweek Scripture Study & Fellowship',
    location: 'Parish Hall Room 4',
    lead: 'Pastor Thomas',
  },
  {
    day: 'Thursday',
    time: '9:00 AM',
    title: 'Community Food Pantry Outreach',
    location: 'Main Hall',
    lead: 'Deacon Mark',
  },
  {
    day: 'Saturday',
    time: '8:00 AM',
    title: 'Monthly Men & Women Community Breakfast',
    location: 'Fellowship Center',
    lead: 'Elder Joseph',
  },
  {
    day: 'Sunday',
    time: '9:00 AM & 11:00 AM',
    title: 'Sunday Worship Services & Children Sunday School',
    location: 'Main Sanctuary',
    lead: 'Rev. Jonathan Miller',
  },
]

/**
 * Functional Decoy Readings & Parish Calendar
 *
 * Designed as an unremarkable, fully functioning church tool that holds up
 * under hostile physical inspection. Rendered as a full fixed layer.
 */
export function DecoyReadings() {
  const [activeTab, setActiveTab] = useState<'bible' | 'calendar' | 'notes'>('bible')
  const [selectedPassageKey, setSelectedPassageKey] = useState<string>('psalm-23')
  const [readingChecked, setReadingChecked] = useState<Record<string, boolean>>({
    morning: true,
    evening: false,
  })
  const [studyNote, setStudyNote] = useState<string>(
    'Reflecting on patience and gentleness. Sunday sermon passage to re-read: Psalm 23.'
  )

  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  const currentPassage = PASSAGES[selectedPassageKey] || PASSAGES['psalm-23']

  return (
    <div
      data-testid="decoy-readings-root"
      className="fixed inset-0 z-[100] flex flex-col overflow-auto bg-slate-50 text-slate-800 antialiased"
    >
      {/* Top Banner - Unremarkable Parish Header */}
      <header className="border-b border-slate-200 bg-white px-6 py-4 shadow-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-700 text-white font-serif font-bold text-lg">
              †
            </div>
            <div>
              <h1 className="font-serif text-lg font-semibold text-slate-900 tracking-tight">
                Daily Scripture &amp; Parish Calendar
              </h1>
              <p className="text-xs text-slate-500">{today} · Lectionary Year B</p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium text-slate-600">
            <button
              onClick={() => setActiveTab('bible')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                activeTab === 'bible'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'hover:text-slate-900'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              Bible Study
            </button>
            <button
              onClick={() => setActiveTab('calendar')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                activeTab === 'calendar'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'hover:text-slate-900'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              Parish Calendar
            </button>
            <button
              onClick={() => setActiveTab('notes')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                activeTab === 'notes'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'hover:text-slate-900'
              }`}
            >
              <BookMarked className="h-3.5 w-3.5" />
              Study Notes
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="mx-auto w-full max-w-4xl flex-1 p-6 md:p-8">
        {activeTab === 'bible' && (
          <div className="space-y-6">
            {/* Daily Checklist Tracker */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
                Today&apos;s Reading Checklist
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-100 p-3 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={readingChecked.morning}
                    onChange={(e) =>
                      setReadingChecked((prev) => ({ ...prev, morning: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div>
                    <div className="text-sm font-medium text-slate-800">Morning Reading</div>
                    <div className="text-xs text-slate-500">Psalm 23 · Completed</div>
                  </div>
                </label>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-100 p-3 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={readingChecked.evening}
                    onChange={(e) =>
                      setReadingChecked((prev) => ({ ...prev, evening: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div>
                    <div className="text-sm font-medium text-slate-800">Evening Reading</div>
                    <div className="text-xs text-slate-500">Proverbs 3:5-8 · In Progress</div>
                  </div>
                </label>
              </div>
            </div>

            {/* Passage Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500 mr-1">Select Passage:</span>
              {Object.entries(PASSAGES).map(([key, passage]) => (
                <button
                  key={key}
                  onClick={() => setSelectedPassageKey(key)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    selectedPassageKey === key
                      ? 'bg-emerald-800 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {passage.ref}
                </button>
              ))}
            </div>

            {/* Scripture Viewer Card */}
            <article className="rounded-xl border border-slate-200 bg-white p-6 md:p-8 shadow-sm">
              <div className="border-b border-slate-100 pb-4">
                <span className="text-xs font-medium uppercase tracking-widest text-emerald-700">
                  {currentPassage.ref} (King James Version)
                </span>
                <h2 className="mt-1 font-serif text-2xl font-semibold text-slate-900">
                  {currentPassage.title}
                </h2>
              </div>

              <div className="mt-6 space-y-3 leading-relaxed font-serif text-slate-800 text-base md:text-lg">
                {currentPassage.verses.map((v) => (
                  <p key={v.num} className="flex gap-2">
                    <sup className="text-xs font-sans font-bold text-slate-500 select-none">
                      {v.num}
                    </sup>
                    <span>{v.text}</span>
                  </p>
                ))}
              </div>
            </article>
          </div>
        )}

        {activeTab === 'calendar' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-slate-900">
                    Parish Weekly Calendar
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Grace Community Fellowship · All congregational events
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                  Fall Term
                </span>
              </div>

              <div className="mt-6 divide-y divide-slate-100">
                {CALENDAR_EVENTS.map((evt, idx) => (
                  <div key={idx} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-emerald-800 text-sm">{evt.day}</span>
                        <span className="text-xs text-slate-500">·</span>
                        <span className="text-xs text-slate-500">{evt.time}</span>
                      </div>
                      <h3 className="text-base font-medium text-slate-800 mt-0.5">{evt.title}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {evt.location} — Facilitated by {evt.lead}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-md self-start sm:self-center">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Confirmed
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'notes' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="font-serif text-xl font-semibold text-slate-900">
                Personal Devotional Journal &amp; Scripture Notes
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Your private notes for prayer reflections and Sunday sermon study.
              </p>

              <div className="mt-4">
                <textarea aria-label="Your thoughts on today's readings"
                  rows={8}
                  value={studyNote}
                  onChange={(e) => setStudyNote(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 p-4 font-sans text-sm text-slate-800 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  placeholder="Record your thoughts on today's readings..."
                />
              </div>

              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>Stored locally for personal devotion.</span>
                <span className="text-emerald-700 font-medium">Auto-saved</span>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        Lectionary Companion · Daily Devotions &amp; Parish Announcements
      </footer>
    </div>
  )
}
