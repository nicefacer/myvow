/**
 * Presigned shop upload (Slice 23): POST /api/media/uploads -> PUT bytes ->
 * POST .../complete. scopeId is the shop Product id; only its seller (or an
 * admin, for MyVow's own listings) may upload. Returns the mediaId.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export type ShopMediaPurpose = 'shop-product-image' | 'shop-product-file'

export async function uploadShopMedia(productId: string, purpose: ShopMediaPurpose, file: File): Promise<string> {
  const startRes = await fetch('/api/media/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      purpose,
      scopeId: productId,
      contentType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      originalName: file.name,
    }),
  })
  if (!startRes.ok) {
    const body = await startRes.json().catch(() => ({}))
    throw new Error(body?.error || 'Could not start the upload.')
  }
  const { mediaId, uploadUrl, headers } = await startRes.json()
  const putRes = await fetch(uploadUrl, { method: 'PUT', headers, body: file })
  if (!putRes.ok) throw new Error('The upload failed. Please try again.')
  const completeRes = await fetch(`/api/media/uploads/${mediaId}/complete`, { method: 'POST' })
  if (!completeRes.ok) {
    const body = await completeRes.json().catch(() => ({}))
    throw new Error(body?.error || 'Could not finish the upload.')
  }
  return mediaId as string
}
