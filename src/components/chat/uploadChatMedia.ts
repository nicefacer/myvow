/**
 * Presigned chat-media upload: POST /api/media/uploads -> PUT bytes ->
 * POST .../complete. scopeId is the conversation id. Returns the mediaId.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export type ChatMediaPurpose = 'chat-image' | 'chat-video' | 'chat-audio'

export async function uploadChatMedia(
  conversationId: string,
  purpose: ChatMediaPurpose,
  file: Blob,
  originalName: string
): Promise<string> {
  const startRes = await fetch('/api/media/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      purpose,
      scopeId: conversationId,
      contentType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      originalName,
    }),
  })
  if (!startRes.ok) {
    const body = await startRes.json().catch(() => ({}))
    throw new Error(body?.error || 'Could not start upload.')
  }
  const { mediaId, uploadUrl, headers } = await startRes.json()

  const putRes = await fetch(uploadUrl, { method: 'PUT', headers, body: file })
  if (!putRes.ok) throw new Error('Upload failed.')

  const completeRes = await fetch(`/api/media/uploads/${mediaId}/complete`, { method: 'POST' })
  if (!completeRes.ok) {
    const body = await completeRes.json().catch(() => ({}))
    throw new Error(body?.error || 'Could not finish upload.')
  }
  return mediaId as string
}
