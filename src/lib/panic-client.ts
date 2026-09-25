/** Key prefixes holding anything conversational. */
export const CHAT_STORAGE_PREFIXES = ['chatrestore:', 'myvow-chat:', 'ai-conversation:']

/**
 * Clears chat keys from the given storages.
 *
 * Keys are collected before any are removed. Removing during iteration shifts
 * the indices and silently skips half of them, which on this code path means
 * leaving the user's chat draft on a device they just fled.
 *
 * Each storage is wrapped separately: a private window or a browser set to
 * block site data throws on access, and a panic control that throws is a panic
 * control that does not work.
 */
export function purgeChatState(storages: Storage[]): void {
  for (const storage of storages) {
    try {
      const doomed: string[] = []
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i)
        if (key && CHAT_STORAGE_PREFIXES.some((p) => key.startsWith(p))) doomed.push(key)
      }
      doomed.forEach((k) => storage.removeItem(k))
    } catch {
      // Nothing to do, and nothing to report to someone who is mid-panic.
    }
  }
}
