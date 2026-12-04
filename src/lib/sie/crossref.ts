/**
 * The cross-reference graph over passage records.
 *
 * Built from the records at module load, and validated: a crossReferences
 * entry naming a record that does not exist is a bug that should fail a
 * test rather than silently produce a shorter list at runtime.
 *
 * Links are treated as undirected for traversal even though they are
 * authored one way. If Ephesians 4:26 points at James 1:19, a member who
 * arrives at James should still be shown Ephesians; requiring authors to
 * write every link twice would guarantee the two halves eventually
 * disagreed.
 *
 * Pure: no database, no network, no clock.
 */
import type { PassageRecord } from '@/lib/sie/types'
import { PASSAGE_RECORDS, recordById } from '@/lib/sie/records'

/** record id -> ids it links to, in either direction, de-duplicated. */
const GRAPH = ((): Map<string, Set<string>> => {
  const graph = new Map<string, Set<string>>()
  const edge = (from: string, to: string) => {
    const set = graph.get(from)
    if (set) set.add(to)
    else graph.set(from, new Set([to]))
  }

  for (const record of PASSAGE_RECORDS) {
    if (!graph.has(record.id)) graph.set(record.id, new Set())
    for (const target of record.crossReferences) {
      // A dangling link is dropped here and reported by validate(); the
      // graph stays consistent either way.
      if (!recordById(target)) continue
      edge(record.id, target)
      edge(target, record.id)
    }
  }
  return graph
})()

/** Ids of records cross-referenced from this one, in either direction. */
export function neighbours(id: string): string[] {
  return Array.from(GRAPH.get(id) ?? []).sort()
}

/** Records cross-referenced from this one. */
export function relatedRecords(id: string): PassageRecord[] {
  return neighbours(id)
    .map((n) => recordById(n))
    .filter((r): r is PassageRecord => r !== undefined)
}

/**
 * Cross-references for a set of records, excluding those already selected.
 *
 * Used to offer a member the passage that qualifies the one they were
 * given -- the Luke 17:3 beside the Matthew 18:22 -- which is the whole
 * reason the graph exists. Ordered by how many of the selected records
 * point at each candidate, so the most connected qualifier comes first.
 */
export function expandWith(ids: string[], limit = 3): PassageRecord[] {
  const selected = new Set(ids)
  const counts = new Map<string, number>()

  for (const id of ids) {
    for (const n of neighbours(id)) {
      if (selected.has(n)) continue
      counts.set(n, (counts.get(n) ?? 0) + 1)
    }
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([id]) => recordById(id))
    .filter((r): r is PassageRecord => r !== undefined)
}

/** Links naming a record that does not exist. Should always be empty. */
export function danglingReferences(): Array<{ from: string; to: string }> {
  const dangling: Array<{ from: string; to: string }> = []
  for (const record of PASSAGE_RECORDS) {
    for (const target of record.crossReferences) {
      if (!recordById(target)) dangling.push({ from: record.id, to: target })
    }
  }
  return dangling
}
