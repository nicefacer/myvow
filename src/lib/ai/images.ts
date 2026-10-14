/**
 * Image generation for the blog AI assistant (Slice 17).
 *
 * Goes through the same Together client as every other model call
 * (src/lib/ai/together.ts), so there is no new provider and no second key.
 * The model id is an env override with a documented default:
 *
 *   BLOG_AI_IMAGE_MODEL   default 'black-forest-labs/FLUX.1-schnell'
 *
 * Returns raw bytes for the caller to put in the object store -- an external
 * image URL is never returned or stored. Never throws on an API error: it
 * returns null (and logs the HTTP status only, not the prompt) so the route can
 * answer 503 cleanly.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { togetherClient, hasTogetherKey } from '@/lib/ai/together'

export const DEFAULT_BLOG_IMAGE_MODEL = 'black-forest-labs/FLUX.1-schnell'

export function isImageGenConfigured(): boolean {
  return hasTogetherKey()
}

export async function generateBlogImage(prompt: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!isImageGenConfigured()) return null
  const text = prompt.replace(/\s+/g, ' ').trim().slice(0, 1000)
  if (!text) return null

  try {
    const res = await togetherClient().images.generate(
      {
        model: process.env.BLOG_AI_IMAGE_MODEL?.trim() || DEFAULT_BLOG_IMAGE_MODEL,
        prompt: text,
        n: 1,
        response_format: 'b64_json',
      },
      { timeout: 90_000, maxRetries: 1 }
    )
    const b64 = res.data?.[0]?.b64_json
    if (!b64) {
      console.warn('[ai/images] generateBlogImage: no image in response')
      return null
    }
    const bytes = Buffer.from(b64, 'base64')
    if (bytes.length === 0) return null
    return { bytes, contentType: sniffImageType(bytes) }
  } catch (err) {
    console.warn('[ai/images] generateBlogImage failed, status:', (err as { status?: number })?.status ?? 'unknown')
    return null
  }
}

/** The content type from the file's magic bytes; PNG unless it is clearly JPEG or WebP. */
function sniffImageType(b: Buffer): string {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return 'image/png'
}
