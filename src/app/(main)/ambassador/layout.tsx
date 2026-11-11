import { pageMetadata } from '@/lib/seo'

/**
 * Metadata for /ambassador.
 *
 * In a layout because the page is a client component -- it holds the
 * application form and its submitted state.
 */
export const metadata = pageMetadata({
  title: 'Become a MyVow Ambassador',
  description:
    'Lead marriage restoration in your church and community as a MyVow Ambassador. Get training, resources and a share of what you help build. Apply online.',
  path: '/ambassador',
  keywords: [
    'myvow ambassador',
    'marriage ministry leader',
    'church marriage ministry',
    'ministry partner program',
  ],
})

export default function AmbassadorLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
