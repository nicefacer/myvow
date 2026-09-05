/**
 * @jest-environment node
 */
import { gunzipSync } from 'zlib'
import { readFileSync } from 'fs'
import path from 'path'
import { normaliseCitation, formatCitation, wordingOverlap } from '@/lib/scripture/citations'
import { resolveBook } from '@/lib/scripture/books'

const GZ = path.join(process.cwd(), 'prisma/data/scripture/web-protestant.txt.gz')

/** Canonical citation -> verse text, straight from the committed corpus. */
function corpus(): Map<string, string> {
  const map = new Map<string, string>()
  for (const line of gunzipSync(readFileSync(GZ)).toString('utf8').split(String.fromCharCode(10))) {
    const m = /^([A-Z0-9]{3})\s+(\d+):(\d+)\s+(.+)$/.exec(line.trim())
    if (!m) continue
    const book = resolveBook(m[1])
    if (!book) continue
    map.set(`${book} ${m[2]}:${m[3]}`, m[4].trim())
  }
  return map
}

// Every template verse must match the public-domain corpus. Guards against
// copyrighted wording being reintroduced later without anyone noticing.
it('every seeded template verse matches the WEB corpus', () => {
  const source = readFileSync(path.join(process.cwd(), 'src/lib/covenant-plan.ts'), 'utf8')
  const pairs = Array.from(
    source.matchAll(/scripture:\s*'([^']*)',\s*\n\s*scriptureReference:\s*'([^']+)'/g)
  ).map((m) => ({ text: m[1], reference: m[2] }))

  expect(pairs).toHaveLength(21)

  const verses = corpus()
  const failures: string[] = []
  for (const pair of pairs) {
    const citation = normaliseCitation(pair.reference)
    if (!citation) {
      failures.push(`${pair.reference}: does not resolve to a canonical citation`)
      continue
    }
    const verse = verses.get(formatCitation(citation))
    if (!verse) {
      failures.push(`${pair.reference}: not present in the corpus`)
      continue
    }
    const score = wordingOverlap(pair.text, verse)
    if (score < 0.9) {
      failures.push(
        `${pair.reference}: overlap ${score.toFixed(2)}\n    template: ${pair.text}\n    WEB:      ${verse}`
      )
    }
  }
  expect(failures).toEqual([])
})

export {}
