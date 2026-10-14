'use client'

import { useState } from 'react'
import { Loader2, Sparkles, ImagePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FeatureLock } from '@/components/plans/FeatureLock'
import type { Plan } from '@/lib/plans'

export const AI_ARTICLE_TYPES = ['Devotional', 'HowTo', 'Testimony', 'Encouragement', 'Announcement'] as const
export type AiArticleType = (typeof AI_ARTICLE_TYPES)[number]

const ARTICLE_TYPE_LABEL: Record<AiArticleType, string> = {
  Devotional: 'Devotional',
  HowTo: 'How-to',
  Testimony: 'Testimony',
  Encouragement: 'Encouragement',
  Announcement: 'Announcement',
}

const WORDS_MIN = 150
const WORDS_MAX = 2000

/**
 * HTML <img> tag for an AI image stored in our object store (read via the media route).
 * Built client-side from the server-issued mediaId only (no user text), so it renders on
 * the public post, which uses raw HTML. NOTE: the dashboard PostReader is plain text and
 * still shows the tag literally; a sanitizing reader is a separate follow-up.
 */
export function aiImageTag(mediaId: string): string {
  return `<img src="/api/media/objects/${mediaId}" alt="" />`
}

/** Map a failed AI route response to a message the author can act on. */
function errorMessage(status: number, serverMessage?: string): string {
  if (status === 503) return 'AI is not available right now. You can still write your post by hand.'
  if (status === 429) return "You have reached today's daily limit for AI blog tools. Try again tomorrow."
  if (status === 402 || status === 403) return 'AI writing tools are part of a paid plan. Upgrade to use them.'
  if (status === 401) return 'Please sign in again to use the AI tools.'
  return serverMessage || 'Something went wrong. Please try again.'
}

async function postJson(url: string, body: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

interface AiAssistPanelProps {
  currentPlan: Plan
  upgradeHref?: string
  /** Called with a generated draft; the host replaces its title + content. */
  onDraft: (draft: { title: string; content: string }) => void
  /** Called with markdown for a generated image; the host appends it to its content. */
  onInsertImage: (markdown: string) => void
}

/**
 * AI assist for the blog editor: draft an article from a topic, and generate
 * an image to drop into the post. Paid (ai_content) -- a Free member sees the
 * upgrade prompt via FeatureLock instead of the controls.
 */
export function AiAssistPanel({ currentPlan, upgradeHref, onDraft, onInsertImage }: AiAssistPanelProps) {
  return (
    <FeatureLock
      plan={currentPlan}
      feature="ai_content"
      upgradeHref={upgradeHref}
      reason="AI writing and image tools are a Covenant Stander feature."
    >
      <AiAssistControls onDraft={onDraft} onInsertImage={onInsertImage} />
    </FeatureLock>
  )
}

function AiAssistControls({
  onDraft,
  onInsertImage,
}: Pick<AiAssistPanelProps, 'onDraft' | 'onInsertImage'>) {
  const [topic, setTopic] = useState('')
  const [articleType, setArticleType] = useState<AiArticleType>('Devotional')
  const [wordCountTarget, setWordCountTarget] = useState(500)
  const [writing, setWriting] = useState(false)
  const [writeError, setWriteError] = useState('')

  const [imagePrompt, setImagePrompt] = useState('')
  const [imaging, setImaging] = useState(false)
  const [imageError, setImageError] = useState('')
  const [imageAdded, setImageAdded] = useState(false)

  async function generate() {
    setWriteError('')
    setWriting(true)
    try {
      const { ok, status, data } = await postJson('/api/blog/ai/write', {
        topic: topic.trim(),
        articleType,
        wordCountTarget,
      })
      if (!ok) {
        setWriteError(errorMessage(status, data?.error))
        return
      }
      onDraft({ title: String(data.title ?? ''), content: String(data.content ?? '') })
    } catch {
      setWriteError('Something went wrong. Please try again.')
    } finally {
      setWriting(false)
    }
  }

  async function generateImage() {
    setImageError('')
    setImageAdded(false)
    setImaging(true)
    try {
      const { ok, status, data } = await postJson('/api/blog/ai/image', { prompt: imagePrompt.trim() })
      if (!ok || !data?.mediaId) {
        setImageError(ok ? errorMessage(503) : errorMessage(status, data?.error))
        return
      }
      onInsertImage(aiImageTag(String(data.mediaId)))
      setImageAdded(true)
    } catch {
      setImageError('Something went wrong. Please try again.')
    } finally {
      setImaging(false)
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border border-plum-100 bg-plum-50/40 p-4">
      <p className="text-sm font-medium text-slate-800 flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-plum-600" />
        AI writing assistant
      </p>
      <p className="text-xs text-slate-500">
        Drafts a starting point you can edit. Generating replaces the title and content below.
      </p>

      <div className="space-y-1.5">
        <Label htmlFor="ai-topic">Topic</Label>
        <Input
          id="ai-topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={500}
          placeholder="e.g. Finding peace after a hard season"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ai-article-type">Article type</Label>
          <select
            id="ai-article-type"
            value={articleType}
            onChange={(e) => setArticleType(e.target.value as AiArticleType)}
            className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
          >
            {AI_ARTICLE_TYPES.map((t) => (
              <option key={t} value={t}>
                {ARTICLE_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ai-word-count">Target length (words)</Label>
          <Input
            id="ai-word-count"
            type="number"
            min={WORDS_MIN}
            max={WORDS_MAX}
            step={50}
            value={wordCountTarget}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value, 10)
              setWordCountTarget(Number.isNaN(n) ? WORDS_MIN : Math.min(WORDS_MAX, Math.max(WORDS_MIN, n)))
            }}
          />
        </div>
      </div>

      {writeError && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          {writeError}
        </p>
      )}
      <Button type="button" onClick={generate} disabled={writing || topic.trim().length < 3}>
        {writing ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Generate'}
      </Button>

      <div className="border-t border-plum-100 pt-4 space-y-1.5">
        <Label htmlFor="ai-image-prompt">Image prompt</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="ai-image-prompt"
            value={imagePrompt}
            onChange={(e) => setImagePrompt(e.target.value)}
            maxLength={500}
            placeholder="e.g. Sunrise over a quiet field, soft watercolor"
          />
          <Button
            type="button"
            variant="outline"
            onClick={generateImage}
            disabled={imaging || imagePrompt.trim().length < 3}
            className="shrink-0"
          >
            {imaging ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4 mr-1" />}
            Generate image
          </Button>
        </div>
        {imageError && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
            {imageError}
          </p>
        )}
        {imageAdded && <p className="text-xs text-slate-500">Image added to the end of your content.</p>}
      </div>
    </div>
  )
}
