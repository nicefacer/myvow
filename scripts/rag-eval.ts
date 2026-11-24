/**
 * Runs a library's evaluation set through retrieval and reports the metrics.
 *
 *   npx ts-node --project scripts/tsconfig.json scripts/rag-eval.ts --set path/to/set.json
 *
 * Exits non-zero only when a quality gate was actually MISSED. An unmeasured
 * gate does not fail the run, because there is nothing to have failed -- and a
 * run that failed for lack of data would get the harness disabled rather than
 * the data authored.
 *
 * What this script does NOT do is invent an evaluation set. See
 * docs/knowledge-platform-eval.md: a question set authored by whoever built the
 * retrieval measures how well retrieval finds passages that person chose, which
 * is a number that only goes up. The set has to come from someone inside the
 * tradition being served, and until it does the quality metrics read NOT
 * MEASURED.
 */
import './load-env'
import { readFileSync } from 'fs'
import {
  attributionAccuracy,
  citationAccuracy,
  evaluateQualityGates,
  mrr,
  parseEvalSet,
  recallAt,
  rejectedCitationRate,
  type EvalResult,
  type EvalSet,
} from '../src/lib/knowledge/eval'
import { exportEvalSet, MIN_JUDGED_QUESTIONS } from '../src/lib/knowledge/eval-judging'
import { searchSermons } from '../src/lib/sermons/search'
import { sermonAiAdapter } from '../src/lib/sermons/ai'

function argOf(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 || i === process.argv.length - 1 ? null : process.argv[i + 1]
}

/** Reads a set from disk. The validation itself lives in eval.ts, so it is tested. */
function loadSet(path: string): EvalSet {
  return parseEvalSet(JSON.parse(readFileSync(path, 'utf8')))
}

function format(value: number | null): string {
  return value === null ? 'not measured' : `${(value * 100).toFixed(1)}%`
}

async function run(): Promise<number> {
  const path = argOf('set')
  const ownerId = argOf('owner')

  if (!path && !ownerId) {
    console.error('Usage:')
    console.error('  rag-eval.ts --owner <knowledge owner id>   (from recorded judgements)')
    console.error('  rag-eval.ts --set path/to/set.json         (from a file)')
    console.error('See docs/knowledge-platform-eval.md.')
    return 2
  }
  if (path && ownerId) {
    console.error('Give --owner or --set, not both.')
    return 2
  }

  // The usual path is --owner: the set is built from what a library's own
  // leaders judged in the admin queue, so there is no file to keep in step
  // with the judgements. --set stays for a set authored by hand.
  const set = ownerId ? await exportEvalSet(ownerId) : loadSet(path as string)
  console.log(`Set: ${ownerId ? `recorded judgements for owner ${ownerId}` : path}`)
  console.log(`Authored by: ${set.authoredBy} (${set.tradition})`)
  console.log(`Questions: ${set.questions.length}`)
  if (set.placeholder) {
    console.log('')
    console.log('This set is a placeholder, so no quality metric will be scored.')
    if (ownerId) {
      console.log(
        `Fewer than ${MIN_JUDGED_QUESTIONS} questions have been judged for this library. ` +
          'Judge more at /admin/knowledge-eval.'
      )
    }
  }
  console.log('')

  const results: EvalResult[] = []
  for (const question of set.questions) {
    // One embedding per question, the same way a turn does it, so the numbers
    // describe the retrieval a member actually gets rather than a tidier
    // version of it.
    const [queryEmbedding] = await sermonAiAdapter.embed([question.question])
    const hits = await searchSermons({
      ownerId: question.ownerId,
      queryEmbedding,
      queryText: question.question,
      // Wider than a turn's default: Recall@10 needs ten results to look at.
      limit: 10,
    })
    results.push({
      questionId: question.id,
      // searchSermons returns passages, and a passage's identity for recall is
      // its chunk. The document id plus the ordinal is that identity.
      retrievedChunkIds: hits.map((h) => `${h.sermonId}:${h.ordinal}`),
      suppliedSources: hits.map((h) => (h.author ? `"${h.sermonTitle}" by ${h.author}` : `"${h.sermonTitle}"`)),
    })
  }

  const measured: Record<string, number | null> = {
    'Recall@5': recallAt(5, results, set),
    'Recall@10': recallAt(10, results, set),
    MRR: mrr(results, set),
    'Citation correctness': citationAccuracy(results),
    'Attribution correctness': attributionAccuracy(results),
    'Rejected-citation rate': rejectedCitationRate(results),
    // Not derived from retrieval. Reported as unmeasured here rather than
    // guessed: it is a property of the ingestion queue over a period, and a
    // number invented from this run would be a number about nothing.
    'Ingestion jobs succeeding': null,
  }

  console.log('Metrics')
  for (const [name, value] of Object.entries(measured)) {
    console.log(`  ${name.padEnd(26)} ${format(value)}`)
  }
  console.log('')

  console.log('Quality gates')
  let missed = 0
  for (const verdict of evaluateQualityGates(measured, set)) {
    if (verdict.status === 'not_measured') {
      console.log(`  NOT MEASURED  ${verdict.metric}: ${verdict.reason}`)
      continue
    }
    const shown = `${(verdict.value * 100).toFixed(1)}% (needs ${(verdict.atLeast * 100).toFixed(0)}%)`
    if (verdict.status === 'met') {
      console.log(`  met           ${verdict.metric}: ${shown}`)
    } else {
      missed += 1
      console.log(`  MISSED        ${verdict.metric}: ${shown}`)
    }
  }
  console.log('')

  if (missed > 0) {
    console.error(`${missed} quality gate(s) missed.`)
    return 1
  }
  console.log('No quality gate was missed.')
  console.log('Correctness gates are enforced by the test suites; see the docs.')
  return 0
}

run()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(2)
  })
