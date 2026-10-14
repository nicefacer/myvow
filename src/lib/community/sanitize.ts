/**
 * Community post/comment text is plain text. This strips any HTML a user
 * pastes so no markup, and in particular no clickable/unfurled link, survives:
 * an anchor keeps only its visible text, every other tag is removed. Bare URLs
 * are left as plain text; the renderer never turns them into links, so MyVow
 * never displays or fetches off-platform content (owner's link policy).
 */
export function sanitizeCommunityText(raw: string, maxLen = 5000): string {
  const noTags = String(raw ?? '')
    // <script>/<style> ... </...> including contents
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    // any remaining tag (opening/closing) -> removed, keeping inner text
    .replace(/<\/?[a-z][^>]*>/gi, '')
  const noControl = noTags.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  const collapsed = noControl
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return collapsed.slice(0, maxLen)
}
