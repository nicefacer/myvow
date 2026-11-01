/**
 * One nonced <script type="application/ld+json"> block.
 *
 * The nonce is not optional here. This app's CSP sets script-src with
 * 'strict-dynamic' and no 'unsafe-inline', and a browser applies script-src to
 * every inline <script> element including a non-executable JSON-LD one -- so
 * an un-nonced block is reported as a violation and, in strict browsers,
 * stripped before anything can read it. The middleware puts the nonce on the
 * `x-nonce` request header; a server component reads it with next/headers and
 * passes it in.
 *
 * JSON.stringify output is escaped for the one sequence that could end the
 * script element early. The data here is authored in the repository, but the
 * same component renders rows an editor will one day type, and "</script>" in
 * an article title should not be able to break out of the block.
 */
export function JsonLd({ data, nonce }: { data: object; nonce?: string }) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c')

  return (
    <script
      type="application/ld+json"
      nonce={nonce}
      // The browser hides a nonce attribute's value from the DOM once the
      // document is parsed, so React's hydration check sees the server HTML
      // and the client tree disagree about this one attribute and logs a
      // mismatch. The markup is identical and there is nothing to patch up --
      // the block is static JSON that never re-renders.
      suppressHydrationWarning
      // Static, server-rendered JSON. No user input reaches it unescaped.
      dangerouslySetInnerHTML={{ __html: json }}
    />
  )
}
