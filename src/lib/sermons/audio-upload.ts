/**
 * What an uploaded sermon file is allowed to be.
 *
 * The browser's declared type is a claim by the uploader, not a fact, so the
 * first bytes are read as well and the two must agree. A file that is not
 * audio never reaches storage, and the stored name's extension is replaced by
 * the one the bytes prove -- the transcription service picks its decoder by
 * extension, and a stored "sermon.html" is a name nobody should be handed.
 */
import { ALLOWED_CONTENT_TYPES, MAX_BLOB_BYTES } from '@/lib/storage/blob'

export type AudioContentType = 'audio/mpeg' | 'audio/mp4' | 'audio/wav' | 'audio/webm' | 'audio/ogg'

export const MAX_AUDIO_BYTES = MAX_BLOB_BYTES

/** Declared types browsers actually send, mapped to the one stored. */
const DECLARED: Readonly<Record<string, AudioContentType>> = {
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/mp4': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
}

const EXTENSION: Readonly<Record<AudioContentType, string>> = {
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/wav': '.wav',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
}

export function isDeclaredAudioType(type: string): boolean {
  return type in DECLARED
}

function ascii(buf: Buffer, start: number, end: number): string {
  return buf.subarray(start, end).toString('latin1')
}

/** The container format the bytes are in, or null if not one we accept. */
export function sniffAudio(buf: Buffer): AudioContentType | null {
  if (buf.byteLength < 12) return null
  if (ascii(buf, 0, 3) === 'ID3') return 'audio/mpeg'
  // An MPEG audio frame header: 11 set sync bits, then a layer that is not
  // the reserved value 00.
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0) return 'audio/mpeg'
  if (ascii(buf, 4, 8) === 'ftyp') return 'audio/mp4'
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WAVE') return 'audio/wav'
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm'
  if (ascii(buf, 0, 4) === 'OggS') return 'audio/ogg'
  return null
}

export type AudioVerdict =
  | { ok: true; contentType: AudioContentType; filename: string }
  | { ok: false; status: 400 | 413 | 415; error: string }

export function validateAudioUpload(input: {
  buffer: Buffer
  declaredType: string
  filename: string
}): AudioVerdict {
  const size = input.buffer.byteLength
  if (size === 0) return { ok: false, status: 400, error: 'The audio file is empty.' }
  if (size > MAX_AUDIO_BYTES) {
    return { ok: false, status: 413, error: `Audio must be ${MAX_AUDIO_BYTES} bytes or smaller.` }
  }
  const declared = DECLARED[input.declaredType]
  if (!declared) {
    return { ok: false, status: 415, error: 'Unsupported audio type.' }
  }
  const actual = sniffAudio(input.buffer)
  if (!actual || actual !== declared) {
    return {
      ok: false,
      status: 415,
      error: 'The file does not contain audio of the declared type.',
    }
  }
  if (!ALLOWED_CONTENT_TYPES.has(actual)) {
    return { ok: false, status: 415, error: 'Unsupported audio type.' }
  }
  const base = (input.filename.split(/[/\\]/).pop() ?? '').trim()
  const dot = base.lastIndexOf('.')
  const stem = (dot > 0 ? base.slice(0, dot) : base) || 'sermon'
  return { ok: true, contentType: actual, filename: `${stem}${EXTENSION[actual]}` }
}
