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

  // capjs-core lazily imports esbuild (optional, for minifying its
  // instrumentation script). Leaving it external stops webpack trying to
  // bundle esbuild's platform binaries into the server build.
  serverExternalPackages: ['capjs-core', 'esbuild'],
  // @auth/prisma-adapter ships ESM-only ("type": "module", no CJS build).
  // next/jest derives its Jest transformIgnorePatterns from this list, so
  // without it the first test to import a route handler (which pulls in
  // src/lib/auth.ts -> next-auth -> this adapter for real, even though
  // next-auth itself is jest.mock'd) fails to parse with "Unexpected token
  // 'export'". Harmless for the app itself: Next already transpiles
  // everything it bundles for the server build.
  transpilePackages: ['@auth/prisma-adapter'],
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
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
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
      // --- MyVow rebrand: ChatRestore became MyVow AI ---------------------
      { source: '/chatrestore', destination: '/myvow-ai-funding', permanent: true },
      { source: '/chatrestore/deck', destination: '/myvow-ai-funding/deck', permanent: true },
      { source: '/chatrestore/chat', destination: '/myvow-ai/chat', permanent: true },
      { source: '/chatrestore/plan', destination: '/myvow-ai/plan', permanent: true },

      // --- Retired fundraising surfaces -----------------------------------
      { source: '/campaigns', destination: '/programs', permanent: true },
      { source: '/donate', destination: '/myvow-ai', permanent: true },
      { source: '/donate/thank-you', destination: '/myvow-ai', permanent: true },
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
