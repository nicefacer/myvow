/**
 * /indexnow-key.txt -- proof of ownership for IndexNow.
 *
 * IndexNow (Bing, Yandex, Seznam, Naver) accepts a URL submission only when the
 * host serves the submitter's key. The protocol allows the key file to live at
 * any path on the host as long as the submission names it in `keyLocation`,
 * which `scripts/indexnow-submit.ts` does -- so the key comes from the
 * environment rather than being a file named after the key in public/.
 *
 * The key is not a secret: anyone can read it here by design. All it proves is
 * that whoever submits URLs also controls the site. Unset means 404, never an
 * empty 200, because an empty key file fails verification silently.
 */
export const dynamic = 'force-dynamic'

export function GET() {
  const key = process.env.INDEXNOW_KEY?.trim()
  if (!key) return new Response('Not found', { status: 404 })
  return new Response(key, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
