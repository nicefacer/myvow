const rateMap = new Map<string, { count: number; resetTime: number }>()

export function rateLimit({
  key,
  limit = 10,
  windowMs = 60_000,
}: {
  key: string
  limit?: number
  windowMs?: number
}): { success: boolean; remaining: number } {
  const now = Date.now()
  const entry = rateMap.get(key)

  if (!entry || now > entry.resetTime) {
    rateMap.set(key, { count: 1, resetTime: now + windowMs })
    return { success: true, remaining: limit - 1 }
  }

  if (entry.count >= limit) {
    return { success: false, remaining: 0 }
  }

  entry.count++
  return { success: true, remaining: limit - entry.count }
}

// Cleanup old entries periodically. unref'd so a cleanup timer never holds
// the event loop open -- in a serverless function that delays teardown, and
// in the test runner it produces a "worker failed to exit gracefully" warning.
// Guarded because `unref` is a Node Timeout method: the edge runtime returns a
// number from setInterval and would throw on it.
const sweeper = setInterval(() => {
  const now = Date.now()
  for (const [key, entry] of rateMap.entries()) {
    if (now > entry.resetTime) rateMap.delete(key)
  }
}, 60_000)

if (typeof sweeper === 'object' && typeof sweeper.unref === 'function') sweeper.unref()
