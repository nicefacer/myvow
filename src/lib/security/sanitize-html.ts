/**
 * The allow-list every stored HTML string passes through before it is kept.
 *
 * Course content never needed this: lessons are stored as TipTap JSON and
 * rendered through an allow-list walker (src/lib/course-builder/rich-text.ts),
 * so no stored string is ever handed to the browser as markup. Blog articles
 * are the exception -- they are authored and stored as HTML, and
 * src/components/blog/live-post-reader.tsx renders `post.content` with
 * `dangerouslySetInnerHTML`.
 *
 * `POST /api/blog` stored that HTML verbatim. Any signed-in member could
 * create a post, a COMMUNITY-audience post publishes immediately with no
 * approval step, and the reader rendered whatever was in it -- so a member
 * could put markup of their choosing in front of every other member. The
 * app's CSP (`script-src 'self' 'nonce-...' 'strict-dynamic'`, no
 * `unsafe-inline`) blocks the script half of that in a browser that honours
 * it, but `style-src` does allow inline CSS, CSP_REPORT_ONLY=1 exists as a
 * documented rollback lever, and a single response header is not where the
 * decision belongs. Content is sanitized on the way IN, and the CSP goes back
 * to being the second layer it was meant to be.
 *
 * Sanitizing on write rather than on read is deliberate: the database then
 * holds only clean markup, so every current and future reader of the column
 * (the API, an export, an email digest, an RSS feed) is safe without each one
 * having to remember.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import sanitizeHtmlLib from 'sanitize-html'

/**
 * What an article may contain: prose, headings, lists, quotes, tables,
 * emphasis, links and images. No <script>, <style>, <iframe>, <object>,
 * <form> or <input>, and no event handlers -- `sanitize-html` drops every
 * attribute not named below, which includes every `on*`.
 */
const ALLOWED_TAGS = [
  'p', 'br', 'hr', 'div', 'span', 'blockquote', 'pre', 'code',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'mark', 'small',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
]

/**
 * Attributes kept per tag. `class` is allowed because the reader styles
 * articles with Tailwind's prose classes and authors paste class-bearing
 * markup; `style` is NOT -- inline CSS is the one injection the CSP does not
 * stop, and an article has no need of it.
 */
const ALLOWED_ATTRIBUTES: Record<string, string[]> = {
  a: ['href', 'title', 'name', 'target', 'rel'],
  img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
  th: ['colspan', 'rowspan', 'scope'],
  td: ['colspan', 'rowspan'],
  '*': ['class', 'id', 'dir', 'lang'],
}

/**
 * Link and image schemes. `javascript:` is absent, which is the point;
 * `data:` is absent too, so a data-URI image cannot smuggle SVG script in
 * past a browser that executes it.
 */
const ALLOWED_SCHEMES = ['http', 'https', 'mailto']

const OPTIONS: sanitizeHtmlLib.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: ALLOWED_ATTRIBUTES,
  allowedSchemes: ALLOWED_SCHEMES,
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  // A relative href or src stays allowed (same-origin media and internal
  // links); only a foreign scheme is refused.
  allowProtocolRelative: false,
  // Drop the contents of a disallowed tag as well as the tag, so stripping
  // <script> does not leave its source behind as visible text.
  nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'iframe'],
  transformTags: {
    // Any link that leaves the site opens detached from it. `noopener` is the
    // security half; `nofollow ugc` says what user-authored links are.
    a: (tagName, attribs) => {
      const href = attribs.href ?? ''
      const external = /^https?:/i.test(href)
      return {
        tagName,
        attribs: external
          ? { ...attribs, target: '_blank', rel: 'noopener noreferrer nofollow ugc' }
          : attribs,
      }
    },
  },
}

/**
 * Cleans one article body.
 *
 * Returns '' for a non-string, so a caller that forgets to validate its input
 * stores nothing rather than storing `undefined` stringified. The result is
 * always a string, and always markup this app is willing to render.
 */
export function sanitizeArticleHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return ''
  return sanitizeHtmlLib(html, OPTIONS)
}

/**
 * Cleans a short, plain-text-only field (a title, an excerpt) by removing
 * markup entirely rather than allow-listing any of it.
 *
 * The blog title and excerpt are rendered as React text, which escapes them,
 * so this is not what stands between them and injection -- it is so that a
 * title reads as a title in a page <title>, an email subject or an RSS entry,
 * none of which escape on the author's behalf.
 */
export function sanitizePlainText(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  return sanitizeHtmlLib(value, { allowedTags: [], allowedAttributes: {} }).trim()
}
