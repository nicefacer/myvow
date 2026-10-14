'use client'

/**
 * Record a voice message with MediaRecorder, upload it (chat-audio, scoped to
 * the conversation) and hand the resulting mediaId to `onRecorded`. Renders a
 * disabled control when MediaRecorder / getUserMedia are unavailable.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useEffect, useRef, useState } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'
import { uploadChatMedia } from './uploadChatMedia'

function recordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  )
}

const MIME_CANDIDATES = ['audio/webm', 'audio/mp4', 'audio/ogg']

export function VoiceRecorder({
  conversationId,
  onRecorded,
  disabled = false,
}: {
  conversationId: string
  onRecorded: (mediaId: string) => void | Promise<void>
  disabled?: boolean
}) {
  const [supported, setSupported] = useState(false)
  const [recording, setRecording] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const unmountedRef = useRef(false)

  useEffect(() => {
    unmountedRef.current = false
    setSupported(recordingSupported())
    return () => {
      // Unmount == the user walked away: DISCARD the clip. Detach the handlers
      // first so stop() cannot upload or send a message they never chose to send.
      unmountedRef.current = true
      const recorder = recorderRef.current
      recorderRef.current = null
      chunksRef.current = []
      if (recorder) {
        recorder.onstop = null
        recorder.ondataavailable = null
        try {
          if (recorder.state !== 'inactive') recorder.stop()
        } catch {
          /* already stopped */
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [])

  if (!supported) {
    return (
      <button
        type="button"
        disabled
        aria-label="Voice message (not supported in this browser)"
        title="Voice messages are not supported in this browser"
        className="p-2 rounded-lg text-slate-300 cursor-not-allowed"
      >
        <Mic className="w-4 h-4" />
      </button>
    )
  }

  async function start() {
    setError('')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setError('Microphone access was denied or is unavailable.')
      return
    }
    if (unmountedRef.current) {
      // Unmounted while the permission prompt was open: release the mic.
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    streamRef.current = stream
    try {
      const mimeType = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported?.(m))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      chunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        streamRef.current = null
        const type = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0]
        const blob = new Blob(chunksRef.current, { type })
        chunksRef.current = []
        if (blob.size === 0 || unmountedRef.current) return
        setUploading(true)
        try {
          const ext = type.split('/')[1] || 'webm'
          const mediaId = await uploadChatMedia(conversationId, 'chat-audio', blob, `voice.${ext}`)
          await onRecorded(mediaId)
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Could not send the voice message.')
        } finally {
          setUploading(false)
        }
      }
      recorderRef.current = recorder
      recorder.start()
      setRecording(true)
    } catch {
      // The mic was granted but the recorder could not start: release it.
      stream.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      recorderRef.current = null
      setError('Voice recording could not be started in this browser.')
    }
  }

  function stop() {
    setRecording(false)
    try {
      recorderRef.current?.stop()
    } catch {
      /* already stopped */
    }
  }

  return (
    <span className="inline-flex items-center gap-1">
      {uploading ? (
        <Loader2 className="w-4 h-4 animate-spin text-plum-400" aria-label="Uploading voice message" />
      ) : recording ? (
        <button type="button" onClick={stop} aria-label="Stop recording and send" className="p-2 rounded-lg bg-red-50 text-red-600">
          <Square className="w-4 h-4" />
        </button>
      ) : (
        <button
          type="button"
          onClick={start}
          disabled={disabled}
          aria-label="Record a voice message"
          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50"
        >
          <Mic className="w-4 h-4" />
        </button>
      )}
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </span>
  )
}
