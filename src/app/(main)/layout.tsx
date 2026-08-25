import { Inter, Playfair_Display } from 'next/font/google'
import { ThemeProvider } from '@/components/theme-provider'
import { AuthProvider } from '@/components/auth-provider'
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
    url: 'https://myvow.app',
    siteName: 'MyVow',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover' as const,
  themeColor: '#0F1E3D',
}

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AuthProvider>
          <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
            <div className="flex min-h-[100dvh] flex-col">
              <Header />
              <main className="flex-1 pb-16 lg:pb-0">{children}</main>
              <Footer />
              <MobileNav />
            </div>
            <Toaster />
          </ThemeProvider>
        </AuthProvider>
    </>
  )
}