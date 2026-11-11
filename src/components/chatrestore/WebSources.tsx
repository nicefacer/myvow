/**
 * The pages an answer rested on, when ChatRestore searched the web for it.
 *
 * The URLs can only be ones the server's search returned this turn -- they are
 * an enum in the response schema -- so this renders them as links without
 * second-guessing. rel="noopener noreferrer nofollow": these are strangers'
 * pages, and the member's conversation should not leak to them as a referrer.
 */
export interface WebSource {
  title: string
  url: string
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function WebSources({ sources, tone = 'light' }: { sources?: WebSource[] | null; tone?: 'light' | 'dark' }) {
  // Belt and braces: the server only ever returns https pages, but a stored
  // turn is still data, and a javascript: URL in an href is script.
  const safe = (sources ?? []).filter((s) => typeof s?.url === 'string' && s.url.startsWith('https://'))
  if (safe.length === 0) return null
  sources = safe
  const heading = tone === 'dark' ? 'text-[#8f8f8f]' : 'text-slate-500'
  const link = tone === 'dark' ? 'text-[#b4b4b4] hover:text-white' : 'text-slate-700 hover:text-rose-700'
  return (
    <div className="mt-3 border-t border-current/10 pt-3" data-testid="web-sources">
      <p className={`text-xs font-medium ${heading}`}>Where this came from</p>
      <ol className="mt-1.5 space-y-1 text-sm">
        {sources.map((s, i) => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className={`underline ${link}`}>
              {i + 1}. {s.title || hostOf(s.url)}
            </a>{' '}
            <span className={`text-xs ${heading}`}>({hostOf(s.url)})</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
