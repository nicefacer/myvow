import { Inter, Playfair_Display } from 'next/font/google'
import './globals.css'
import { headers } from 'next/headers'
import { COMPANY } from '@/lib/company'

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
  openGraph: { images: ['/icons/logo-512.png'] },
  twitter: { card: 'summary', images: ['/icons/logo-512.png'] },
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
        {children}
      </body>
    </html>
  )
}
