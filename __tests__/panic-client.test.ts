import { purgeChatState, CHAT_STORAGE_PREFIXES } from '@/lib/panic-client'

function fakeStorage(entries: Record<string, string>): Storage {
  const map = new Map(Object.entries(entries))
  return {
    get length() {
      return map.size
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  } as Storage
}

describe('purgeChatState', () => {
  it('removes chat keys', () => {
    const s = fakeStorage({ 'chatrestore:draft': 'he hit me', 'myvow-chat:last': 'x' })
    purgeChatState([s])
    expect(s.getItem('chatrestore:draft')).toBeNull()
    expect(s.getItem('myvow-chat:last')).toBeNull()
  })

  it('leaves unrelated keys alone', () => {
    const s = fakeStorage({ theme: 'dark', 'chatrestore:draft': 'x' })
    purgeChatState([s])
    expect(s.getItem('theme')).toBe('dark')
  })

  // A private window, or a browser set to block site data, throws on access.
  // A panic control that throws is a panic control that does not work.
  it('survives a storage that throws', () => {
    const hostile = {
      get length() {
        throw new Error('blocked')
      },
    } as unknown as Storage
    expect(() => purgeChatState([hostile])).not.toThrow()
  })

  it('keeps purging after one storage throws', () => {
    const hostile = {
      get length() {
        throw new Error('blocked')
      },
    } as unknown as Storage
    const good = fakeStorage({ 'chatrestore:draft': 'x' })
    purgeChatState([hostile, good])
    expect(good.length).toBe(0)
  })

  it('purges every storage it is given', () => {
    const a = fakeStorage({ 'chatrestore:draft': 'x' })
    const b = fakeStorage({ 'myvow-chat:y': 'x' })
    purgeChatState([a, b])
    expect(a.length).toBe(0)
    expect(b.length).toBe(0)
  })

  // Collecting keys before removing them matters: removing during iteration
  // shifts the indices and silently skips entries.
  it('removes every matching key, not every other one', () => {
    const s = fakeStorage({
      'chatrestore:a': '1',
      'chatrestore:b': '2',
      'chatrestore:c': '3',
      'chatrestore:d': '4',
    })
    purgeChatState([s])
    expect(s.length).toBe(0)
  })

  it('declares the prefixes it purges', () => {
    expect(CHAT_STORAGE_PREFIXES.length).toBeGreaterThan(0)
  })

  it('handles an empty storage', () => {
    const s = fakeStorage({})
    expect(() => purgeChatState([s])).not.toThrow()
  })
})
