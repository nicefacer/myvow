import { Inter, Playfair_Display } from 'next/font/google'
import './globals.css'
import { headers } from 'next/headers'
import { CookieConsent } from '@/components/legal/CookieConsent'
import { COMPANY } from '@/lib/company'
import { DEFAULT_SHARE_IMAGE, DEFAULT_SHARE_IMAGE_SIZE } from '@/lib/seo'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const playfair = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-playfair',
  display: 'swap',
})

/**
 * Site-wide icons and PWA manifest. Declared on the root layout so every
 * route group — marketing pages, auth portals and all five dashboards —
 * picks up the MyVow mark, not just the pages under (main).
 */
export const metadata = {
  // COMPANY.siteOrigin, not NEXT_PUBLIC_APP_URL. Next resolves every relative
  // URL in metadata against this base -- the Open Graph images below, and every
  // canonical tag -- so an origin that is wrong here is wrong in the <head> of
  // every page on the site. NEXT_PUBLIC_APP_URL falls back to localhost:3000
  // when unset, which meant a deployment missing that one variable advertised
  // `http://localhost:3000/icons/logo-512.png` as its share image and
  // canonicalised the whole site to a loopback address. siteOrigin falls back
  // to the domain the company actually owns and is the single place the
  // canonical origin is defined (see lib/company.ts).
  metadataBase: new URL(COMPANY.siteOrigin),
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/logo-192.png', sizes: '192x192', type: 'image/png' },
    ],
    // A real /favicon.ico, so a browser that asks for it by convention gets
    // the MyVow mark instead of whatever it cached for this host before.
    shortcut: ['/favicon.ico'],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: { images: [{ url: DEFAULT_SHARE_IMAGE, ...DEFAULT_SHARE_IMAGE_SIZE }] },
  twitter: { card: 'summary_large_image', images: [DEFAULT_SHARE_IMAGE] },
  // Ownership proof for Google Search Console, Bing Webmaster Tools and Yandex.
  // Each tool hands out a code; set it in the environment and the meta tag
  // appears on every page. Unset means no tag -- an empty content="" would be
  // a failed verification, not a skipped one. These are read at build time,
  // so set them before `next build`. DNS verification works too and needs no
  // deploy; this is the route that needs no access to the DNS provider.
  verification: siteVerification(),
}

function siteVerification() {
  const google = process.env.GOOGLE_SITE_VERIFICATION?.trim()
  const yandex = process.env.YANDEX_SITE_VERIFICATION?.trim()
  const bing = process.env.BING_SITE_VERIFICATION?.trim()
  return {
    ...(google ? { google } : {}),
    ...(yandex ? { yandex } : {}),
    ...(bing ? { other: { 'msvalidate.01': bing } } : {}),
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Set by middleware. Next stamps this onto its own bootstrap scripts, which
  // is what lets script-src drop 'unsafe-inline' entirely.
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <html lang="en" suppressHydrationWarning>
      <body
        nonce={nonce}
        className={`${inter.variable} ${playfair.variable} font-sans antialiased`}
        suppressHydrationWarning
      >
        {/* First tab stop on every page. Each shell's scroll region is #main-content. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-mv-plum focus:shadow-lg focus:outline focus:outline-2 focus:outline-mv-rose"
        >
          Skip to main content
        </a>
        {children}
        {/*
          Mounted on the ROOT layout, not on (main): cookies are set at
          sign-in, which happens under /auth, and the product subdomains have
          layouts of their own. One mount here covers all of them, and the
          dialog renders nothing once the viewer has answered.
        */}
        <CookieConsent />
      </body>
    </html>
  )
}
