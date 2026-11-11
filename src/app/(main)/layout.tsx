import { Inter, Playfair_Display } from 'next/font/google'
import { headers } from 'next/headers'
import { ThemeProvider } from '@/components/theme-provider'
import { AuthProvider } from '@/components/auth-provider'
import { COMPANY } from '@/lib/company'
import { Header } from '@/components/layout/header'
import { Footer } from '@/components/layout/footer'
import { MobileNav } from '@/components/layout/mobile-nav'
import { Toaster } from '@/components/ui/toaster'
import '../globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const playfair = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-playfair',
  display: 'swap',
})

export const metadata = {
  title: 'MyVow — Restoring Homes Through Faith',
  description: "Restoring broken homes through the power of God's Word and faith-based marriage principles.",
  keywords: ['christian marriage', 'home restoration', 'faith-based counseling', 'ngo', 'ministry'],
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: COMPANY.siteOrigin,
    siteName: 'MyVow',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover' as const,
  themeColor: '#5f2b45',
}

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  // next-themes injects an inline script to set the theme before paint.
  // Without the nonce the CSP blocks it and the page flashes unthemed.
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <>
      <AuthProvider>
          <ThemeProvider attribute="class" defaultTheme="light" enableSystem nonce={nonce}>
            <div className="flex min-h-[100dvh] flex-col">
              <Header />
              <main id="main-content" tabIndex={-1} className="flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0 focus:outline-none">{children}</main>
              <Footer />
              <MobileNav />
            </div>
            <Toaster />
          </ThemeProvider>
        </AuthProvider>
    </>
  )
}