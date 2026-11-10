'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Star, ThumbsUp } from 'lucide-react'

export interface ReviewItem {
  id: string
  overall: number
  communication: number
  knowledge: number
  helpfulness: number
  wouldRecommend: boolean
  comment: string
  authorLabel: string
  createdAt: string
}

const DIMENSIONS = [
  ['overall', 'Overall'],
  ['communication', 'Communication'],
  ['knowledge', 'Knowledge'],
  ['helpfulness', 'Helpfulness'],
] as const

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`w-3.5 h-3.5 ${n <= value ? 'fill-mv-rose text-mv-rose-ink' : 'text-mv-ink/20'}`}
        />
      ))}
    </span>
  )
}

function StarInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" onClick={() => onChange(n)} aria-label={`${n} star`}>
          <Star className={`w-5 h-5 ${n <= value ? 'fill-mv-rose text-mv-rose-ink' : 'text-mv-ink/25 hover:text-mv-rose/50'}`} />
        </button>
      ))}
    </span>
  )
}

export function ProductReviews({
  productId,
  reviews,
  viewerSignedIn,
}: {
  productId: string
  reviews: ReviewItem[]
  viewerSignedIn: boolean
}) {
  const router = useRouter()
  const [form, setForm] = useState({
    overall: 5,
    communication: 5,
    knowledge: 5,
    helpfulness: 5,
    wouldRecommend: true,
    comment: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!form.comment.trim()) {
      setError('Please add a comment.')
      return
    }
    setBusy(true)
    try {
      const res = await fetch(`/api/coach/products/${productId}/reviews`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body?.error ?? 'Could not submit your review.')
      }
      setDone(true)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit your review.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
      <h2 className="font-serif text-xl font-semibold text-mv-plum mb-5">Reviews</h2>

      {reviews.length === 0 ? (
        <p className="text-sm text-mv-ink/65">No reviews yet.</p>
      ) : (
        <div className="space-y-5">
          {reviews.map((r) => (
            <div key={r.id} className="border-b border-mv-plum/10 pb-5 last:border-0 last:pb-0">
              <div className="flex items-center justify-between">
                <span className="font-medium text-mv-plum text-sm">{r.authorLabel}</span>
                <Stars value={r.overall} />
              </div>
              <p className="text-mv-ink/75 text-sm mt-2 leading-relaxed">{r.comment}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-mv-ink/65">
                <span>Communication {r.communication}/5</span>
                <span>Knowledge {r.knowledge}/5</span>
                <span>Helpfulness {r.helpfulness}/5</span>
                {r.wouldRecommend && (
                  <span className="inline-flex items-center gap-1 text-mv-leaf">
                    <ThumbsUp className="w-3 h-3" /> Recommends
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {viewerSignedIn ? (
        done ? (
          <p className="mt-6 text-sm text-mv-leaf">Thank you — your review has been posted.</p>
        ) : (
          <form onSubmit={submit} className="mt-6 border-t border-mv-plum/10 pt-6 space-y-4">
            <h3 className="font-medium text-mv-plum">Leave a review</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              {DIMENSIONS.map(([key, labelText]) => (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-sm text-mv-ink/70">{labelText}</span>
                  <StarInput
                    value={form[key]}
                    onChange={(v) => setForm((f) => ({ ...f, [key]: v }))}
                  />
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-mv-ink/70">
              <input
                type="checkbox"
                checked={form.wouldRecommend}
                onChange={(e) => setForm((f) => ({ ...f, wouldRecommend: e.target.checked }))}
              />
              I would recommend this coach
            </label>
            <textarea aria-label="Your review"
              className="w-full rounded-xl border border-mv-plum/15 px-3 py-2.5 text-sm focus:border-mv-plum focus:ring-2 focus:ring-mv-plum/20 outline-none min-h-[90px]"
              placeholder="Share your experience"
              value={form.comment}
              maxLength={4000}
              onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))}
            />
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-mv-plum text-white px-5 py-2.5 text-sm font-semibold hover:bg-mv-plum-soft disabled:opacity-60"
            >
              {busy ? 'Posting…' : 'Post review'}
            </button>
          </form>
        )
      ) : (
        <p className="mt-6 text-sm text-mv-ink/65 border-t border-mv-plum/10 pt-6">
          Sign in to leave a review.
        </p>
      )}
    </section>
  )
}
