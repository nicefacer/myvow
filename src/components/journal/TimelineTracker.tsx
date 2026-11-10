'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Calendar, Plus, CheckCircle2 } from 'lucide-react'
import { createMarriageEvent } from '@/app/actions/journal'

const EVENT_TYPES = [
  'Important conversation',
  'Boundary established',
  'Boundary broken',
  'Positive progress',
  'Suspected contact',
  'Therapy / Counseling session'
]

export function TimelineTracker({ events }: { events: any[] }) {
  const [isAdding, setIsAdding] = useState(false)
  const [eventType, setEventType] = useState(EVENT_TYPES[0])
  const [description, setDescription] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit() {
    setIsSubmitting(true)
    try {
      await createMarriageEvent(eventType, description)
      setIsAdding(false)
      setDescription('')
      setEventType(EVENT_TYPES[0])
    } catch (error) {
      console.error(error)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="bg-white rounded-3xl p-6 border border-mv-plum/10 shadow-sm">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-mv-plum" />
          <h3 className="font-serif font-bold text-mv-plum">Marriage Timeline</h3>
        </div>
        <Button 
          variant="outline" 
          size="sm" 
          className="border-mv-rose text-mv-plum hover:bg-mv-rose/10"
          onClick={() => setIsAdding(!isAdding)}
        >
          <Plus className="w-4 h-4 mr-1" /> Add Event
        </Button>
      </div>

      {isAdding && (
        <div className="bg-mv-mist-soft rounded-xl p-4 mb-6 border border-mv-rose/30 animate-in slide-in-from-top-2">
          <div className="space-y-4">
            <label className="block">
              <span className="text-xs font-semibold uppercase text-mv-ink/65 mb-1 block">Event Type</span>
              <select 
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full bg-white border border-mv-plum/10 rounded-lg p-2 text-sm text-mv-ink focus:ring-1 focus:ring-mv-rose"
              >
                {EVENT_TYPES.map(type => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold uppercase text-mv-ink/65 mb-1 block">Notes (Optional)</span>
              <input 
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief details..."
                className="w-full bg-white border border-mv-plum/10 rounded-lg p-2 text-sm text-mv-ink focus:ring-1 focus:ring-mv-rose"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setIsAdding(false)}>Cancel</Button>
              <Button size="sm" className="bg-mv-plum text-mv-mist" onClick={handleSubmit} disabled={isSubmitting}>
                {isSubmitting ? 'Saving...' : 'Save Event'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="relative border-l-2 border-mv-rose/30 ml-3 pl-6 space-y-6">
        {events.length === 0 ? (
          <p className="text-sm text-mv-ink/65 italic">No events recorded yet. Documenting events helps reveal patterns over time.</p>
        ) : (
          events.map((event, idx) => (
            <div key={event.id} className="relative">
              {/* Timeline dot */}
              <div className="absolute -left-[31px] top-1 w-3 h-3 bg-mv-rose rounded-full border-2 border-white shadow-sm"></div>
              
              <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 mb-1">
                <span className="font-semibold text-mv-plum">{event.eventType}</span>
                <span className="text-xs text-mv-ink/65 font-medium">
                  {new Date(event.eventDate).toLocaleDateString()}
                </span>
              </div>
              {event.description && (
                <p className="text-sm text-mv-ink/80">{event.description}</p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
