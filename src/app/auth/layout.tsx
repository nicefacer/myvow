import { Inter, Playfair_Display } from 'next/font/google'
import { headers } from 'next/headers'
import { ThemeProvider } from '@/components/theme-provider'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const playfair = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-playfair',
  display: 'swap',
})

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // next-themes injects an inline script to set the theme before paint.
  // Without the nonce the CSP blocks it and the page flashes unthemed.
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <>
        <AuthProvider>
          <ThemeProvider attribute="class" defaultTheme="light" enableSystem nonce={nonce}>
            <div className="flex min-h-[100dvh] flex-col">
              <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">{children}</main>
            </div>
            <Toaster />
          </ThemeProvider>
        </AuthProvider>
    </>
  )
}
