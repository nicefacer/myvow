/**
 * @jest-environment node
 *
 * The get-found checklist items that live in code: pages AI can read
 * (/llms.txt), the IndexNow key file, and the sitemap parser the IndexNow
 * submitter relies on.
 */
import { GET as llms } from '@/app/llms.txt/route'
import { GET as indexnowKey } from '@/app/indexnow-key.txt/route'
import { extractLocs } from '../scripts/indexnow-submit'
import { COMPANY } from '@/lib/company'
import robots from '@/app/robots'

describe('/llms.txt', () => {
  it('is markdown with a title, a summary and absolute links on the canonical origin', async () => {
    const res = llms()
    expect(res.headers.get('content-type')).toContain('text/markdown')
    const body = await res.text()
    expect(body.startsWith(`# ${COMPANY.shortName}\n`)).toBe(true)
    expect(body).toMatch(/^> /m)
    const links = [...body.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1])
    expect(links.length).toBeGreaterThan(10)
    for (const link of links) expect(link.startsWith(COMPANY.siteOrigin)).toBe(true)
  })

  it('links no path that robots.txt keeps crawlers out of', async () => {
    const body = await llms().text()
    const star = (robots().rules as { userAgent?: string | string[]; disallow?: string | string[] }[])
      .find((r) => r.userAgent === '*')
    const disallowed = ([] as string[]).concat(star?.disallow ?? [])
    const paths = [...body.matchAll(/\]\(([^)]+)\)/g)].map((m) => new URL(m[1]).pathname)
    for (const path of paths) {
      for (const prefix of disallowed) expect(path.startsWith(prefix)).toBe(false)
    }
  })

  it('restates that training collection is not permitted', async () => {
    expect(await llms().text()).toMatch(/train/i)
  })
})

describe('/indexnow-key.txt', () => {
  const saved = process.env.INDEXNOW_KEY
  afterEach(() => {
    if (saved === undefined) delete process.env.INDEXNOW_KEY
    else process.env.INDEXNOW_KEY = saved
  })

  it('404s when no key is configured, rather than serving an empty key', async () => {
    delete process.env.INDEXNOW_KEY
    expect(indexnowKey().status).toBe(404)
  })

  it('serves the configured key as plain text', async () => {
    process.env.INDEXNOW_KEY = 'abc123def456'
    const res = indexnowKey()
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('abc123def456')
  })
})

describe('extractLocs', () => {
  it('reads <loc> entries from a urlset and unescapes ampersands', () => {
    const xml = `<?xml version="1.0"?><urlset><url><loc>https://myvow.online/a</loc></url>
      <url><loc> https://myvow.online/b?x=1&amp;y=2 </loc></url></urlset>`
    expect(extractLocs(xml)).toEqual(['https://myvow.online/a', 'https://myvow.online/b?x=1&y=2'])
  })
})
