/**
 * What may be uploaded, for what purpose, and where it is stored.
 *
 * One table decides the allowed content types, the size ceiling and the key
 * prefix for every upload purpose, so an upload route cannot be talked into
 * storing an executable or a 5 GB "image". File extensions come from the
 * content type, never from the client's filename. Keys are built only from
 * UUIDs and that fixed extension, so no user input reaches a storage path.
 *
 * Size ceilings have production defaults and can be tuned per deployment
 * without a code change (MEDIA_MAX_<PURPOSE>_BYTES).
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type MediaPurpose =
  | 'course-image'
  | 'course-video'
  | 'course-file'
  | 'coach-product-image'
  | 'coach-product-video'
  | 'coach-product-file'
  | 'coach-credential-file'
  | 'coach-profile-image'
  | 'community-image'
  | 'community-video'
  | 'chat-image'
  | 'chat-video'
  | 'chat-audio'
  | 'blog-ai-image'
  | 'coach-forum-logo'
  | 'testimonial-video'
  | 'prayer-recording'
  | 'shop-product-image'
  | 'shop-product-file'
  | 'video-captions'

type PurposeRule = {
  /** Storage prefix, following the bucket layout in the Phase 2 roadmap. */
  prefix: string
  /** content type -> file extension */
  types: Record<string, string>
  defaultMaxBytes: number
  envVar: string
  /** Which owning record scopeId points at, and who may upload to it. */
  scope: 'course' | 'coach-product' | 'coach-profile' | 'community-room' | 'conversation' | 'author' | 'coach-forum' | 'shop-product'
}

/** Postgres INTEGER ceiling; MediaObject.sizeBytes is an Int. */
const INT_MAX = 2_147_483_647

export const MEDIA_PURPOSES: Record<MediaPurpose, PurposeRule> = {
  'course-image': {
    prefix: 'thumbnails',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' },
    defaultMaxBytes: 10 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COURSE_IMAGE_BYTES',
    scope: 'course',
  },
  'course-video': {
    prefix: 'videos',
    types: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' },
    defaultMaxBytes: 2_000_000_000,
    envVar: 'MEDIA_MAX_COURSE_VIDEO_BYTES',
    scope: 'course',
  },
  'course-file': {
    prefix: 'worksheets',
    types: { 'application/pdf': 'pdf' },
    defaultMaxBytes: 25 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COURSE_FILE_BYTES',
    scope: 'course',
  },
  'coach-product-image': {
    prefix: 'product-images',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' },
    defaultMaxBytes: 10 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COACH_PRODUCT_IMAGE_BYTES',
    scope: 'coach-product',
  },
  'coach-product-video': {
    prefix: 'product-videos',
    types: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' },
    defaultMaxBytes: 2_000_000_000,
    envVar: 'MEDIA_MAX_COACH_PRODUCT_VIDEO_BYTES',
    scope: 'coach-product',
  },
  'coach-product-file': {
    prefix: 'product-files',
    types: { 'application/pdf': 'pdf', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav' },
    defaultMaxBytes: 50 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COACH_PRODUCT_FILE_BYTES',
    scope: 'coach-product',
  },
  'coach-credential-file': {
    prefix: 'credentials',
    types: {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'application/pdf': 'pdf',
    },
    defaultMaxBytes: 15 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COACH_CREDENTIAL_FILE_BYTES',
    scope: 'coach-profile',
  },
  // A coach's storefront photo or cover image, uploaded rather than linked so
  // it is always on a host the CSP img-src allows. scopeId is the coach's own
  // CoachProfile id; only that coach may upload to it.
  'coach-profile-image': {
    prefix: 'coach-profile-images',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' },
    defaultMaxBytes: 10 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COACH_PROFILE_IMAGE_BYTES',
    scope: 'coach-profile',
  },
  'community-image': {
    prefix: 'community-images',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' },
    defaultMaxBytes: 10 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COMMUNITY_IMAGE_BYTES',
    scope: 'community-room',
  },
  'community-video': {
    prefix: 'community-videos',
    types: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' },
    defaultMaxBytes: 2_000_000_000,
    envVar: 'MEDIA_MAX_COMMUNITY_VIDEO_BYTES',
    scope: 'community-room',
  },
  // Slice 15b: chat attachments and voice messages. scopeId is a Conversation id.
  'chat-image': {
    prefix: 'chat-images',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' },
    defaultMaxBytes: 10 * 1024 * 1024,
    envVar: 'MEDIA_MAX_CHAT_IMAGE_BYTES',
    scope: 'conversation',
  },
  'chat-video': {
    prefix: 'chat-videos',
    types: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' },
    defaultMaxBytes: 200 * 1024 * 1024,
    envVar: 'MEDIA_MAX_CHAT_VIDEO_BYTES',
    scope: 'conversation',
  },
  'chat-audio': {
    prefix: 'chat-audio',
    types: { 'audio/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav' },
    defaultMaxBytes: 25 * 1024 * 1024,
    envVar: 'MEDIA_MAX_CHAT_AUDIO_BYTES',
    scope: 'conversation',
  },
  // Slice 17: AI-generated blog images. scopeId is the AUTHOR's own userId (a
  // cuid); only that user may upload to it. Generated server-side, so no gif.
  'blog-ai-image': {
    prefix: 'blog-images',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' },
    defaultMaxBytes: 10 * 1024 * 1024,
    envVar: 'MEDIA_MAX_BLOG_AI_IMAGE_BYTES',
    scope: 'author',
  },
  // Slice 21: a coach's forum logo. scopeId is the CoachForum id (a cuid); only
  // the coach who owns that forum may upload to it.
  'coach-forum-logo': {
    prefix: 'coach-forum-logos',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' },
    defaultMaxBytes: 5 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COACH_FORUM_LOGO_BYTES',
    scope: 'coach-forum',
  },
  // Slice 18a: a testimonial video. scopeId is the AUTHOR's own userId; only
  // that user may upload to it. Readable by others only once the referencing
  // testimonial is approved/published (see canReadMedia).
  'testimonial-video': {
    prefix: 'testimonial-videos',
    types: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' },
    defaultMaxBytes: 200 * 1024 * 1024,
    envVar: 'MEDIA_MAX_TESTIMONIAL_VIDEO_BYTES',
    scope: 'author',
  },
  // Slice 16b: a recorded prayer-circle session. scopeId is the circle id (a
  // cuid). Written by the egress webhook, not a client upload. Readable only by
  // the circle's leader and members for 7 days after recordedAt; purged at 30
  // days (see canReadMedia and purgePrayerRecordings).
  'prayer-recording': {
    prefix: 'prayer-recordings',
    types: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' },
    defaultMaxBytes: 1024 * 1024 * 1024,
    envVar: 'MEDIA_MAX_PRAYER_RECORDING_BYTES',
    scope: 'author',
  },
  // Slice 23: a shop product's picture. scopeId is the Product id (a cuid);
  // only its seller -- or an admin, for MyVow's own listings -- may upload.
  // Public once the product is PUBLISHED (see canReadMedia).
  'shop-product-image': {
    prefix: 'shop-images',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' },
    defaultMaxBytes: 10 * 1024 * 1024,
    envVar: 'MEDIA_MAX_SHOP_PRODUCT_IMAGE_BYTES',
    scope: 'shop-product',
  },
  // Slice 23: the file a buyer downloads after paying for a digital product.
  // PRIVATE: readable only by its seller, admins, and buyers holding a paid,
  // unrefunded order line for that product (see canReadMedia).
  'shop-product-file': {
    prefix: 'shop-files',
    types: {
      'application/pdf': 'pdf',
      'application/epub+zip': 'epub',
      'audio/mpeg': 'mp3',
      'audio/mp4': 'm4a',
      'video/mp4': 'mp4',
      'application/zip': 'zip',
    },
    defaultMaxBytes: 500 * 1024 * 1024,
    envVar: 'MEDIA_MAX_SHOP_PRODUCT_FILE_BYTES',
    scope: 'shop-product',
  },
  // A caption track for a video (WCAG 1.2.2). Always stored as WebVTT, after
  // the server has parsed and cleaned it (SRT is converted). scopeId is the
  // uploader's own userId. Never read directly: it is served through the
  // video's /captions route under the VIDEO's read rule (src/lib/storage/captions.ts).
  'video-captions': {
    prefix: 'video-captions',
    types: { 'text/vtt': 'vtt' },
    defaultMaxBytes: 512 * 1024,
    envVar: 'MEDIA_MAX_VIDEO_CAPTIONS_BYTES',
    scope: 'author',
  },
}

/**
 * Purposes written ONLY server-side by the LiveKit egress webhook, never by a
 * browser. The public /api/media/uploads route refuses them: a client-created
 * object of these purposes would be referenced by no session or testimonial, so
 * no purge job would ever clean it up. createServerUpload / egress are unaffected.
 */
export const EGRESS_ONLY_PURPOSES: ReadonlySet<MediaPurpose> = new Set<MediaPurpose>([
  'prayer-recording',
  'testimonial-video',
  // Written by the captions route after parsing; a raw browser upload would skip that.
  'video-captions',
])

export function isMediaPurpose(value: unknown): value is MediaPurpose {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MEDIA_PURPOSES, value)
}

export function maxBytesFor(purpose: MediaPurpose, env: NodeJS.ProcessEnv = process.env): number {
  const rule = MEDIA_PURPOSES[purpose]
  const raw = Number.parseInt(env[rule.envVar] ?? '', 10)
  const value = Number.isInteger(raw) && raw > 0 ? raw : rule.defaultMaxBytes
  return Math.min(value, INT_MAX)
}

export type UploadCheck =
  | { ok: true; extension: string; maxBytes: number }
  | { ok: false; error: string }

export function checkUpload(input: {
  purpose: MediaPurpose
  contentType: string
  sizeBytes: number
  env?: NodeJS.ProcessEnv
}): UploadCheck {
  const rule = MEDIA_PURPOSES[input.purpose]
  const contentType = input.contentType.toLowerCase().split(';')[0].trim()
  const extension = rule.types[contentType]
  if (!extension) {
    return { ok: false, error: `That file type is not allowed here. Allowed: ${Object.values(rule.types).join(', ')}.` }
  }
  const maxBytes = maxBytesFor(input.purpose, input.env)
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    return { ok: false, error: 'The file is empty.' }
  }
  if (input.sizeBytes > maxBytes) {
    return { ok: false, error: `The file is too large (maximum ${Math.floor(maxBytes / (1024 * 1024))} MB).` }
  }
  return { ok: true, extension, maxBytes }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** A Prisma cuid: 'c' followed by 24 base-36 chars. Server-generated, path-safe. */
const CUID_RE = /^c[a-z0-9]{20,32}$/

/**
 * A scope id is safe to place in a storage path only if it is a server-generated
 * identifier -- a UUID (course ids) or a cuid (coach product ids, covenant
 * community room ids) -- never anything a client supplied. The object id is
 * always a UUID. Exported so the /api/media/uploads route can validate the
 * client-supplied scopeId against the same rule before it ever reaches
 * mediaKey() -- a strict UUID-only check there would 400 every cuid-scoped
 * purpose (coach-product-*, community-*).
 */
export function isSafeScopeId(value: string): boolean {
  return UUID_RE.test(value) || CUID_RE.test(value)
}

/** `<prefix>/<scopeId>/<objectId>.<ext>` -- generated ids and a fixed extension only. */
export function mediaKey(input: { purpose: MediaPurpose; scopeId: string; objectId: string; extension: string }): string {
  const rule = MEDIA_PURPOSES[input.purpose]
  const scopeId = input.scopeId.toLowerCase()
  const objectId = input.objectId.toLowerCase()
  if (!isSafeScopeId(scopeId)) throw new Error('Media key scopeId must be a generated id (UUID or cuid).')
  if (!UUID_RE.test(objectId)) throw new Error('Media key objectId must be a UUID.')
  if (!Object.values(rule.types).includes(input.extension)) throw new Error('Unexpected extension for this purpose.')
  return `${rule.prefix}/${scopeId}/${objectId}.${input.extension}`
}

/** A safe display name: basename only, printable ASCII, bounded. */
export function safeOriginalName(name: string): string {
  const base = (name.split(/[/\\]/).pop() ?? '').replace(/[^\x20-\x7e]/g, '_').trim()
  return (base || 'file').slice(0, 200)
}
