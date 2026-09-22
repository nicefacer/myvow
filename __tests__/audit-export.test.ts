/**
 * The audit-log CSV export.
 *
 * The load-bearing test here is formula-injection defence. Audit fields are
 * attacker-influenced -- a userEmail, a userAgent, the JSON of a change -- and
 * a spreadsheet runs a cell that starts with =, +, -, @ as a formula. Exporting
 * the audit log must not hand the reviewer a payload, so every such cell is
 * neutralised. The rest pins RFC-4180 quoting and that filters build the query
 * we expect.
 */
import { csvCell, toCsv, auditWhere, EXPORT_ROW_CAP, type AuditRow } from '@/lib/audit-export'

function row(over: Partial<AuditRow> = {}): AuditRow {
  return {
    id: 'a1',
    createdAt: new Date('2026-09-22T10:00:00Z'),
    action: 'UPDATE',
    entity: 'ClinicalExtension',
    entityId: 'c1',
    userEmail: 'admin@myvow.online',
    userId: 'u1',
    ipAddress: '203.0.113.4',
    userAgent: 'Mozilla/5.0',
    changes: '{"status":{"new":"verified"}}',
    ...over,
  }
}

describe('csvCell', () => {
  it('passes plain text through unquoted', () => {
    expect(csvCell('hello')).toBe('hello')
    expect(csvCell(42)).toBe('42')
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
  })

  it('quotes and escapes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('she said "hi"')).toBe('"she said ""hi"""')
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"')
  })

  it('neutralises a cell that would run as a spreadsheet formula', () => {
    // Each dangerous leading character gets a single-quote prefix.
    expect(csvCell('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)")
    expect(csvCell('+1')).toBe("'+1")
    expect(csvCell('-1+2')).toBe("'-1+2")
    expect(csvCell('@cmd')).toBe("'@cmd")
    // And a formula that also needs quoting keeps both: the prefix inside the quotes.
    expect(csvCell('=1,2')).toBe('"\'=1,2"')
  })

  it('leaves a dangerous character in the middle of a cell alone', () => {
    expect(csvCell('a=b')).toBe('a=b')
  })
})

describe('toCsv', () => {
  it('writes a header then one line per row, CRLF-separated', () => {
    const csv = toCsv([row()])
    const lines = csv.split('\r\n')
    expect(lines[0]).toBe(
      'id,createdAt,action,entity,entityId,userEmail,userId,ipAddress,userAgent,changes'
    )
    expect(lines[1]).toContain('a1,2026-09-22T10:00:00.000Z,UPDATE,ClinicalExtension')
    expect(lines).toHaveLength(2)
  })

  it('is header-only for no rows', () => {
    expect(toCsv([]).split('\r\n')).toHaveLength(1)
  })

  it('neutralises a malicious userAgent in a real row', () => {
    const csv = toCsv([row({ userAgent: '=HYPERLINK("http://evil","click")' })])
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""click"")"`)
  })
})

describe('auditWhere', () => {
  it('is empty for no filters', () => {
    expect(auditWhere({})).toEqual({})
  })

  it('builds a createdAt range from from/to', () => {
    const from = new Date('2026-09-01T00:00:00Z')
    const to = new Date('2026-09-30T00:00:00Z')
    expect(auditWhere({ from, to })).toEqual({ createdAt: { gte: from, lte: to } })
    expect(auditWhere({ from })).toEqual({ createdAt: { gte: from } })
  })

  it('matches the actor email case-insensitively, and pins entity and action exactly', () => {
    expect(auditWhere({ entity: 'AuditLog', action: 'EXPORT', userEmail: 'A@B.com' })).toEqual({
      entity: 'AuditLog',
      action: 'EXPORT',
      userEmail: { equals: 'A@B.com', mode: 'insensitive' },
    })
  })

  it('exposes a bounded row cap', () => {
    expect(EXPORT_ROW_CAP).toBeGreaterThan(0)
    expect(EXPORT_ROW_CAP).toBeLessThanOrEqual(100_000)
  })
})
