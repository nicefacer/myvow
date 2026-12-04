/**
 * @jest-environment node
 */
import { gunzipSync } from 'zlib'
import { readFileSync } from 'fs'
import path from 'path'
import { normaliseCitation, formatCitation } from '@/lib/scripture/citations'
import { quoteMatchesVerse } from '@/lib/scripture/quotes'
import { resolveBook } from '@/lib/scripture/books'

const GZ = path.join(process.cwd(), 'prisma/data/scripture/web-protestant.txt.gz')

interface Pair {
  text: string
  reference: string
}

/** Canonical citation -> verse text, straight from the committed corpus. */
function corpus(): Map<string, string> {
  const map = new Map<string, string>()
  for (const line of gunzipSync(readFileSync(GZ)).toString('utf8').split(String.fromCharCode(10))) {
    const m = /^([A-Z0-9]{3})\s+(\d+):(\d+)\s+(.+)$/.exec(line.trim())
    if (!m) continue
    const book = resolveBook(m[1], 'PROTESTANT')
    if (!book) continue
    map.set(`${book} ${m[2]}:${m[3]}`, m[4].trim())
  }
  return map
}

/** covenant-plan.ts's plan-step shape: adjacent `scripture` / `scriptureReference` fields. */
function pairsFromCovenantPlan(source: string): Pair[] {
  return Array.from(
    source.matchAll(/scripture:\s*'([^']*)',\s*\n\s*scriptureReference:\s*'([^']+)'/g)
  ).map((m) => ({ text: m[1], reference: m[2] }))
}

/** chat-guard.ts's crisis payload: adjacent `scripture_references` / `scripture_explanation` fields. */
function pairsFromChatGuard(source: string): Pair[] {
  return Array.from(
    source.matchAll(
      /scripture_references:\s*\[\s*'([^']+)'\s*\]\s*,\s*\n\s*scripture_explanation:\s*'([^']*)'/g
    )
  ).map((m) => ({ text: m[2], reference: m[1] }))
}

// Every template verse must match the public-domain corpus. Guards against
// copyrighted wording being reintroduced later without anyone noticing --
// whether in the covenant-plan templates or the chat-guard crisis payload.
it('every seeded scripture string matches the WEB corpus', () => {
  const covenantPlanSource = readFileSync(path.join(process.cwd(), 'src/lib/covenant-plan.ts'), 'utf8')
  const chatGuardSource = readFileSync(path.join(process.cwd(), 'src/lib/chat-guard.ts'), 'utf8')

  const covenantPlanPairs = pairsFromCovenantPlan(covenantPlanSource)
  const chatGuardPairs = pairsFromChatGuard(chatGuardSource)

  expect(covenantPlanPairs).toHaveLength(21)
  expect(chatGuardPairs).toHaveLength(1)

  const verses = corpus()
  const failures: string[] = []
  for (const pair of [...covenantPlanPairs, ...chatGuardPairs]) {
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
    if (!quoteMatchesVerse(pair.text, verse)) {
      failures.push(`${pair.reference}: does not match\n    template: ${pair.text}\n    WEB:      ${verse}`)
    }
  }
  expect(failures).toEqual([])
})

export {}
