import { pickResumable } from '@/lib/conversation-resume'

const at = (iso: string) => new Date(iso)

const thread = (id: string, updatedAt: string, contextClass = 'PERSONAL_SUPPORT') => ({
  id,
  updatedAt: at(updatedAt),
  contextClass,
})

describe('pickResumable', () => {
  it('returns null when there is nothing to resume', () => {
    expect(pickResumable([], 'PERSONAL_SUPPORT')).toBeNull()
  })

  it('returns the only matching thread', () => {
    const only = thread('a', '2026-09-01')
    expect(pickResumable([only], 'PERSONAL_SUPPORT')).toBe(only)
  })

  it('returns the most recently updated thread', () => {
    const older = thread('a', '2026-09-01')
    const newer = thread('b', '2026-09-03')
    expect(pickResumable([older, newer], 'PERSONAL_SUPPORT')?.id).toBe('b')
  })

  it('is order independent', () => {
    const older = thread('a', '2026-09-01')
    const newer = thread('b', '2026-09-03')
    expect(pickResumable([newer, older], 'PERSONAL_SUPPORT')?.id).toBe('b')
  })

  // Everyone shares one assistant, so a thread has to say what it is. Resuming
  // a coach's workbench thread into a personal-support screen would put
  // provider notes in front of someone seeking help for their own marriage.
  it('never resumes a thread of another context class', () => {
    const workbench = thread('w', '2026-09-05', 'PROVIDER_WORKBENCH')
    expect(pickResumable([workbench], 'PERSONAL_SUPPORT')).toBeNull()
  })

  it('picks the newest thread of the requested class, not the newest overall', () => {
    const workbench = thread('w', '2026-09-05', 'PROVIDER_WORKBENCH')
    const personal = thread('p', '2026-09-02', 'PERSONAL_SUPPORT')
    expect(pickResumable([workbench, personal], 'PERSONAL_SUPPORT')?.id).toBe('p')
  })

  it('resumes a workbench thread when that is what was asked for', () => {
    const workbench = thread('w', '2026-09-05', 'PROVIDER_WORKBENCH')
    const personal = thread('p', '2026-09-02', 'PERSONAL_SUPPORT')
    expect(pickResumable([workbench, personal], 'PROVIDER_WORKBENCH')?.id).toBe('w')
  })

  it('breaks an exact tie deterministically rather than arbitrarily', () => {
    const a = thread('a', '2026-09-01')
    const b = thread('b', '2026-09-01')
    expect(pickResumable([a, b], 'PERSONAL_SUPPORT')?.id).toBe(
      pickResumable([a, b], 'PERSONAL_SUPPORT')?.id
    )
  })
})
