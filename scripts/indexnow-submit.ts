/**
 * Submit every URL in the live sitemaps to IndexNow.
 *
 *   INDEXNOW_KEY=... npm run seo:indexnow
 *   INDEXNOW_KEY=... npm run seo:indexnow -- --origin=https://myvow.online --dry-run
 *
 * IndexNow is the one search-engine submission that is fully automatic: one
 * POST reaches Bing (and through it DuckDuckGo, Yahoo, Ecosia and ChatGPT
 * search), Yandex, Seznam and Naver. Google does not take part; it reads the
 * sitemap from Search Console instead.
 *
 * It reads the sitemaps from the deployed site rather than from the database,
 * so what it submits is exactly what a crawler would find -- a URL that only
 * exists locally is never announced. The deploy workflow runs it after a
 * production release passes its health checks.
 *
 * The key is verified by the engines against /indexnow-key.txt on the same
 * host (see src/app/indexnow-key.txt/route.ts), which serves INDEXNOW_KEY from
 * the server's environment. The same value must be set here.
 */

const ENDPOINT = 'https://api.indexnow.org/indexnow'
/** The protocol caps one submission at 10,000 URLs. */
const BATCH = 10_000

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : undefined
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': 'MyVow-IndexNow/1.0' } })
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  return res.text()
}

/** `<loc>` values, whether the file is a urlset or a sitemap index. */
export function extractLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) =>
    m[1].replace(/&amp;/g, '&'),
  )
}

async function main() {
  const key = process.env.INDEXNOW_KEY?.trim()
  if (!key) throw new Error('INDEXNOW_KEY is not set')
  const origin = new URL(arg('origin') ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'https://myvow.online')
    .origin
  const host = new URL(origin).hostname
  const dryRun = process.argv.includes('--dry-run')

  // Refuse to submit until the key file is actually live, or every engine
  // rejects the batch with a 403 that looks like an outage.
  const served = (await fetchText(`${origin}/indexnow-key.txt`)).trim()
  if (served !== key) throw new Error(`${origin}/indexnow-key.txt does not serve INDEXNOW_KEY`)

  const urls = new Set<string>()
  for (const sitemap of [`${origin}/sitemap.xml`, `${origin}/blog/sitemap.xml`]) {
    for (const loc of extractLocs(await fetchText(sitemap))) {
      // Only this host. The protocol rejects a batch containing any other.
      if (new URL(loc).hostname === host) urls.add(loc)
    }
  }

  const list = [...urls]
  console.log(`${list.length} URLs from ${host}${dryRun ? ' (dry run)' : ''}`)
  if (dryRun || list.length === 0) return

  for (let i = 0; i < list.length; i += BATCH) {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${origin}/indexnow-key.txt`,
        urlList: list.slice(i, i + BATCH),
      }),
    })
    // 200 = accepted, 202 = accepted, key verification pending.
    if (res.status !== 200 && res.status !== 202) {
      throw new Error(`IndexNow answered ${res.status}: ${await res.text()}`)
    }
    console.log(`Submitted ${Math.min(i + BATCH, list.length)}/${list.length} (HTTP ${res.status})`)
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
