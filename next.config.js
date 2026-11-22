/** @type {import('next').NextConfig} */
const nextConfig = {
  // 'standalone' is only for production builds; enabling it in dev on Next 15
  // causes routes-manifest.json / next-font-manifest.json to not be generated,
  // which triggers ENOENT 500s in `next dev`.
  ...(process.env.NODE_ENV === 'production' ? { output: 'standalone' } : {}),
  // Verification builds can be pointed at a separate output directory with
  // NEXT_DIST_DIR, so running `next build` never overwrites the .next folder a
  // running `next dev` is serving from. Sharing it corrupts the dev server's
  // module registry and surfaces as "originalFactory is undefined".
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),

  // The To Do NEXT planning documents are read from disk at request time by
  // /admin/to-do-next and its download route. They are markdown files under
  // docs/, not imports, so Next's file tracing cannot infer them and a
  // standalone build would ship a page whose every download 404s. public/
  // would have shipped them for free and is exactly wrong: these are internal
  // drafts, and the whole point of the admin route is that a session decides
  // who gets them.
  outputFileTracingIncludes: {
    '/admin/to-do-next': ['./docs/to-do-next/**'],
    '/api/admin/to-do-next/[slug]': ['./docs/to-do-next/**'],
    // The knowledge cron runs document extraction. pdfjs is reached by dynamic
    // import of a deep path, which Next's tracing does not follow, so the
    // standalone output would ship without the parser and every EXTRACT job
    // would fail at require time in production and nowhere else.
    '/api/cron/knowledge-jobs': [
      './node_modules/pdfjs-dist/legacy/**',
      './node_modules/pdfjs-dist/package.json',
      // Metrics for the fourteen standard fonts. Nothing imports these -- the
      // parser is handed the directory as a path at runtime -- so tracing
      // would not find them, and a PDF naming Helvetica without embedding it
      // would log a warning on every document in production and nowhere else.
      './node_modules/pdfjs-dist/standard_fonts/**',
    ],
  },

  // capjs-core lazily imports esbuild (optional, for minifying its
  // instrumentation script). Leaving it external stops webpack trying to
  // bundle esbuild's platform binaries into the server build.
  // pdfjs-dist is left external for the same reason: it is a 37 MB parser with
  // an optional native canvas it does not need for text extraction, loaded by
  // dynamic import only when a contributed document is actually being read
  // (src/lib/knowledge/extract.ts). Bundling it would pull the browser build
  // and the canvas binaries into the server output.
  serverExternalPackages: ['capjs-core', 'esbuild', 'pdfjs-dist'],
  // @auth/prisma-adapter ships ESM-only ("type": "module", no CJS build).
  // next/jest derives its Jest transformIgnorePatterns from this list, so
  // without it the first test to import a route handler (which pulls in
  // src/lib/auth.ts -> next-auth -> this adapter for real, even though
  // next-auth itself is jest.mock'd) fails to parse with "Unexpected token
  // 'export'". Harmless for the app itself: Next already transpiles
  // everything it bundles for the server build.
  transpilePackages: ['@auth/prisma-adapter'],

  // Webpack gives a chunk 120s to arrive, counted from the moment the browser
  // inserts the <script> tag -- not from when the server starts answering. In
  // dev that clock routinely starts while the route is still being compiled on
  // demand: a cold start here is ~30s to boot the server plus ~40s to build the
  // first page (most of it postcss over globals.css), and a tab left open
  // across a restart waits for both. The chunk is fine; it just arrives late,
  // and the browser reports it as a ChunkLoadError naming whichever component
  // happened to be rendering, which sends you looking at innocent code.
  //
  // Production never hits this -- every chunk is on disk before the first
  // request -- so the longer deadline is dev-only rather than a blanket raise
  // that would also mask a genuinely unreachable chunk in a deployed build.
  webpack: (config, { dev }) => {
    if (dev) config.output.chunkLoadTimeout = 5 * 60 * 1000
    return config
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.myvow.app',
      },
    ],
  },
  async headers() {
    // Static, policy-level headers. These live here rather than in middleware
    // so they also cover paths the middleware matcher excludes (static assets).
    //
    // Note there is no certificate pinning: HPKP was removed from every
    // browser and has no web equivalent. HSTS preload plus a CAA DNS record is
    // the operative control. Pinning belongs in a native client, if one is
    // ever built.
    // HSTS forces https for the whole host, with a two-year, preload-eligible
    // max-age. That is correct in production and actively harmful in dev: the
    // dev server is plain http on localhost, so a browser that caches this
    // entry then upgrades every request (including next-auth's /api/auth/*
    // fetches behind signOut) to https and fails with "Failed to fetch" -- and
    // the poisoned entry persists for two years. Emit it only in production.
    const isProd = process.env.NODE_ENV === 'production'
    return [
      {
        source: '/:path*',
        headers: [
          ...(isProd
            ? [
                {
                  key: 'Strict-Transport-Security',
                  value: 'max-age=63072000; includeSubDomains; preload',
                },
              ]
            : []),
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        ],
      },
    ]
  },

  async redirects() {
    return [
      // --- Rebrand: the assistant is ChatRestore again ---------------------
      //
      // The reverse redirects that used to live here (/chatrestore ->
      // /myvow-ai, from when the product was renamed the other way) had to go.
      // Once the real routes moved to /chatrestore they would have hijacked
      // the very pages they name and sent them to URLs that no longer exist.
      //
      // The wildcards cover every child route in one rule, so a page added
      // under /chatrestore later keeps its old link working for free.
      { source: '/myvow-ai', destination: '/chatrestore', permanent: true },
      { source: '/myvow-ai/:path*', destination: '/chatrestore/:path*', permanent: true },
      { source: '/myvow-ai-funding', destination: '/chatrestore-funding', permanent: true },
      {
        source: '/myvow-ai-funding/:path*',
        destination: '/chatrestore-funding/:path*',
        permanent: true,
      },
      // Admin back-office screens, renamed with the product.
      { source: '/admin/myvow-ai-:section', destination: '/admin/chatrestore-:section', permanent: true },
      // Portal dashboards.
      { source: '/staff/dashboard/myvow-ai', destination: '/staff/dashboard/chatrestore', permanent: true },
      { source: '/client/dashboard/myvow-ai', destination: '/client/dashboard/chatrestore', permanent: true },
      {
        source: '/ambassador/dashboard/myvow-ai',
        destination: '/ambassador/dashboard/chatrestore',
        permanent: true,
      },

      // --- Retired fundraising surfaces -----------------------------------
      { source: '/campaigns', destination: '/programs', permanent: true },
      { source: '/donate', destination: '/chatrestore', permanent: true },
      { source: '/donate/thank-you', destination: '/chatrestore', permanent: true },
      { source: '/donor', destination: '/account', permanent: true },
      { source: '/scholarship', destination: '/programs', permanent: true },

      // --- Coach auth consolidated onto the single /auth/o/login portal -----
      { source: '/coach/login', destination: '/auth/o/login', permanent: true },
      { source: '/coach/register', destination: '/register', permanent: true },

      // --- Login paths: /auth/<letter> now lives at /auth/<letter>/login ---
      { source: '/auth/c', destination: '/auth/c/login', permanent: false },
      { source: '/auth/a', destination: '/auth/a/login', permanent: false },
      { source: '/auth/d', destination: '/auth/d/login', permanent: false },
      { source: '/auth/s', destination: '/auth/s/login', permanent: false },
      { source: '/auth/o', destination: '/auth/o/login', permanent: false },
      { source: '/auth/admin', destination: '/auth/d/login', permanent: false },
    ]
  },
}

module.exports = nextConfig
