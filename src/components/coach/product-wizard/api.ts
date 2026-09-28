'use client'

/**
 * Client calls for the product wizard. Thin wrappers over the /api/coach/products
 * routes, plus the presigned-upload dance for media (reusing /api/media/uploads).
 */

export class WizardApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string
  ) {
    super(message)
    this.name = 'WizardApiError'
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new WizardApiError(res.status, body?.error ?? 'Something went wrong.', body?.field)
  }
  return res.json() as Promise<T>
}

export function createProduct(productType: string, title: string) {
  return req<{ product: { id: string; slug: string } }>('/api/coach/products', {
    method: 'POST',
    body: JSON.stringify({ productType, title }),
  })
}

export function patchProduct(productId: string, patch: Record<string, unknown>) {
  return req<{ product: unknown }>(`/api/coach/products/${productId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export function putPackages(productId: string, packages: unknown[]) {
  return req(`/api/coach/products/${productId}/packages`, {
    method: 'PUT',
    body: JSON.stringify({ packages }),
  })
}

export function putBenefits(productId: string, benefits: string[]) {
  return req(`/api/coach/products/${productId}/benefits`, {
    method: 'PUT',
    body: JSON.stringify({ benefits }),
  })
}

export function putExtras(productId: string, extras: unknown[]) {
  return req(`/api/coach/products/${productId}/extras`, {
    method: 'PUT',
    body: JSON.stringify({ extras }),
  })
}

export function putFaqs(productId: string, faqs: unknown[]) {
  return req(`/api/coach/products/${productId}/faqs`, {
    method: 'PUT',
    body: JSON.stringify({ faqs }),
  })
}

export function publishProduct(productId: string, visibility: 'DRAFT' | 'PUBLISHED' | 'PRIVATE') {
  return req<{ product: { visibility: string } }>(`/api/coach/products/${productId}/publish`, {
    method: 'POST',
    body: JSON.stringify({ visibility }),
  })
}

export function attachMedia(productId: string, mediaObjectId: string, makeHero: boolean) {
  return req<{ media: { id: string } }>(`/api/coach/products/${productId}/media`, {
    method: 'POST',
    body: JSON.stringify({ mediaObjectId, makeHero }),
  })
}

export function removeMedia(productId: string, mediaRowId: string) {
  return req(`/api/coach/products/${productId}/media/${mediaRowId}`, { method: 'DELETE' })
}

export function setHeroMedia(productId: string, mediaRowId: string) {
  return req(`/api/coach/products/${productId}/media/${mediaRowId}`, {
    method: 'PATCH',
    body: JSON.stringify({ makeHero: true }),
  })
}

/** Presign, PUT the bytes, then confirm. Returns the MediaObject id. */
export async function uploadProductMedia(
  file: File,
  productId: string,
  purpose: 'coach-product-image' | 'coach-product-video' | 'coach-product-file'
): Promise<string> {
  const start = await req<{ mediaId: string; uploadUrl: string; headers: Record<string, string> }>(
    '/api/media/uploads',
    {
      method: 'POST',
      body: JSON.stringify({
        purpose,
        scopeId: productId,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        originalName: file.name,
      }),
    }
  )
  const put = await fetch(start.uploadUrl, { method: 'PUT', headers: start.headers, body: file })
  if (!put.ok) throw new WizardApiError(put.status, 'Upload failed.')
  await req(`/api/media/uploads/${start.mediaId}/complete`, { method: 'POST' })
  return start.mediaId
}

/** Which upload purpose a file's type maps to. */
export function purposeForFile(file: File): 'coach-product-image' | 'coach-product-video' | 'coach-product-file' {
  if (file.type.startsWith('image/')) return 'coach-product-image'
  if (file.type.startsWith('video/')) return 'coach-product-video'
  return 'coach-product-file'
}
