/** @jest-environment jsdom */
import { render, screen } from '@testing-library/react'
import { readFileSync } from 'fs'
import { join } from 'path'

import { BrandedForumHeader } from '@/components/coach/forum/BrandedForumHeader'

describe('BrandedForumHeader', () => {
  it('renders name and slogan', () => {
    render(<BrandedForumHeader name="Grace Circle" slogan="Walk together" />)
    expect(screen.getByRole('heading', { name: 'Grace Circle' })).toBeTruthy()
    expect(screen.getByText('Walk together')).toBeTruthy()
  })

  it('applies the brandColor accent as an inline style', () => {
    render(<BrandedForumHeader name="Grace Circle" brandColor="#336699" />)
    const header = screen.getByTestId('forum-header')
    expect(header.style.borderColor).toBe('rgb(51, 102, 153)')
    expect(screen.getByRole('heading').style.color).toBe('rgb(51, 102, 153)')
  })

  it('ignores a non-hex brandColor', () => {
    render(<BrandedForumHeader name="X" brandColor="red; background:url(x)" />)
    expect(screen.getByTestId('forum-header').getAttribute('style')).toBeNull()
  })

  it('renders a mailto link for contactEmail', () => {
    render(<BrandedForumHeader name="X" contactEmail="coach@example.com" />)
    expect(screen.getByRole('link', { name: 'Email' }).getAttribute('href')).toBe('mailto:coach@example.com')
  })

  it('does not render a mailto for an email carrying mailto header-injection characters', () => {
    for (const bad of ['a@example.com?bcc=x@evil.test', 'a b@example.com', 'a@example.com&cc=x', 'a@example.com#x', 'a@nodot']) {
      const { unmount } = render(<BrandedForumHeader name="X" contactEmail={bad} />)
      expect(screen.queryByRole('link', { name: 'Email' })).toBeNull()
      unmount()
    }
  })

  it('renders an external link with rel=noopener noreferrer for contactUrl', () => {
    render(<BrandedForumHeader name="X" contactUrl="https://example.com/coach" />)
    const a = screen.getByRole('link', { name: 'Website' })
    expect(a.getAttribute('href')).toBe('https://example.com/coach')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('does not link a non-http contactUrl', () => {
    render(<BrandedForumHeader name="X" contactUrl="javascript:alert(1)" />)
    expect(screen.queryByRole('link', { name: 'Website' })).toBeNull()
  })

  it('renders the logo img when logoUrl is given, none otherwise', () => {
    const { container, rerender } = render(<BrandedForumHeader name="X" logoUrl="/api/media/objects/m1" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/api/media/objects/m1')
    rerender(<BrandedForumHeader name="X" />)
    expect(container.querySelector('img')).toBeNull()
  })

  it('shows the member count only when a number is passed', () => {
    const { rerender } = render(<BrandedForumHeader name="X" memberCount={5} />)
    expect(screen.getByText('5 members')).toBeTruthy()
    rerender(<BrandedForumHeader name="X" memberCount={1} />)
    expect(screen.getByText('1 member')).toBeTruthy()
    rerender(<BrandedForumHeader name="X" memberCount={undefined} />)
    expect(screen.queryByText(/member/)).toBeNull()
  })
})

describe('client forum page wiring', () => {
  const src = readFileSync(
    join(process.cwd(), 'src/app/client/dashboard/coach-forums/[forumId]/page.tsx'),
    'utf8',
  )
  it('renders the shared BrandedForumHeader and gates on settings-aware canView', () => {
    expect(src).toContain("from '@/components/coach/forum/BrandedForumHeader'")
    expect(src).toContain('<BrandedForumHeader')
    expect(src).toContain('canView(role, forum)')
    expect(src).toContain('showMemberCount ? forum._count.members : undefined')
    expect(src).toContain("'/api/media/objects/' + forum.logoMediaId")
  })
})
