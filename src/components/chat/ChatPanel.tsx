'use client'

/**
 * Slice 15b: chat for one conversation (group chat or a 1:1). Renders the
 * message list, a text composer, an attach button (image/video) and a voice
 * recorder. Transport (poll + send) is isolated in useChat.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatDate } from '@/lib/utils'
import { useChat } from './useChat'
import { MessageMedia } from './MessageMedia'
import { VoiceRecorder } from './VoiceRecorder'
import { uploadChatMedia } from './uploadChatMedia'

export function ChatPanel({
  conversationId,
  currentUserId,
  pollMs,
}: {
  conversationId: string
  currentUserId?: string
  pollMs?: number
}) {
  const { messages, loading, error, sending, send } = useChat(conversationId, pollMs)
  const [draft, setDraft] = useState('')
  const [attaching, setAttaching] = useState(false)
  const [attachError, setAttachError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages.length])

  async function submitText(e: React.FormEvent) {
    e.preventDefault()
    const body = draft.trim()
    if (!body) return
    if (await send({ kind: 'TEXT', body })) setDraft('')
  }

  async function attachFile(file: File | undefined) {
    if (!file) return
    setAttachError('')
    setAttaching(true)
    try {
      const isVideo = file.type.startsWith('video/')
      const mediaId = await uploadChatMedia(conversationId, isVideo ? 'chat-video' : 'chat-image', file, file.name)
      await send({ kind: isVideo ? 'VIDEO' : 'IMAGE', attachmentMediaId: mediaId })
    } catch (e) {
      setAttachError(e instanceof Error ? e.message : 'Upload failed.')
    } finally {
      setAttaching(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="space-y-3">
      <div className="max-h-96 min-h-40 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50 p-3 space-y-2" role="log" aria-label="Messages" aria-relevant="additions">
        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-plum-400" /></div>
        ) : messages.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-6">No messages yet -- say hello.</p>
        ) : (
          messages.map((m) => {
            const mine = currentUserId !== undefined && m.senderId === currentUserId
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] rounded-xl px-3 py-2 text-sm ${mine ? 'bg-plum-100 text-slate-900' : 'bg-white border border-slate-100 text-slate-800'}`}>
                  {!mine && <p className="text-xs font-medium text-slate-500">{m.senderName}</p>}
                  {m.kind === 'TEXT' ? (
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  ) : m.attachmentMediaId ? (
                    <MessageMedia mediaId={m.attachmentMediaId} kind={m.kind} />
                  ) : null}
                  <p className="text-[11px] text-slate-500 mt-0.5">{formatDate(m.createdAt)}</p>
                </div>
              </div>
            )
          })
        )}
        <div ref={endRef} />
      </div>

      {(error || attachError) && <p role="alert" className="text-xs text-red-600">{error || attachError}</p>}

      <form onSubmit={submitText} className="flex items-center gap-2">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message..." aria-label="Message" maxLength={4000} />
        <label className={`p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer ${attaching ? 'opacity-50' : ''}`} aria-label="Attach a photo or video">
          {attaching ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            disabled={attaching || sending}
            onChange={(e) => void attachFile(e.target.files?.[0])}
          />
        </label>
        <VoiceRecorder
          conversationId={conversationId}
          disabled={sending || attaching}
          onRecorded={async (mediaId) => {
            await send({ kind: 'VOICE', attachmentMediaId: mediaId })
          }}
        />
        <Button type="submit" disabled={sending || !draft.trim()}>
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send'}
        </Button>
      </form>
    </div>
  )
}
