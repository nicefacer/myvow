import { render, screen } from '@testing-library/react'

const mockList = jest.fn()
jest.mock('@/lib/groups/directory', () => {
  const actual = jest.requireActual('@/lib/groups/directory')
  return { ...actual, listDirectoryGroups: (...args: unknown[]) => mockList(...args) }
})
jest.mock('@/lib/prisma', () => ({ prisma: {} }))

/* eslint-disable @typescript-eslint/no-var-requires */
const GroupDirectoryPage = require('@/app/(main)/groups/directory/page').default
const { Footer } = require('@/components/layout/footer')
/* eslint-enable @typescript-eslint/no-var-requires */

const caGroup = {
  id: 'g1',
  name: 'Faithful Hearts',
  description: 'A weekly Bible study for covenant marriages.',
  memberCount: 7,
  contactInfo: 'leader@example.test',
  meetingSchedule: 'Tuesdays 7pm',
  mode: 'BOTH',
  programActivities: ['BIBLE_STUDY', 'PRAYER'],
  state: 'CA',
  zip: '90210',
}

describe('Group directory page (Slice 15a)', () => {
  beforeEach(() => mockList.mockReset())

  it('renders the groups for the selected state with their discovery fields', async () => {
    mockList.mockResolvedValue([caGroup])
    render(await GroupDirectoryPage({ searchParams: Promise.resolve({ state: 'ca' }) }))

    expect(mockList).toHaveBeenCalledWith('CA')
    expect(screen.getByRole('heading', { name: 'Faithful Hearts' })).toBeInTheDocument()
    expect(screen.getByText('A weekly Bible study for covenant marriages.')).toBeInTheDocument()
    expect(screen.getByText('7 members')).toBeInTheDocument()
    expect(screen.getByText('leader@example.test')).toBeInTheDocument()
    expect(screen.getByText('Tuesdays 7pm')).toBeInTheDocument()
    expect(screen.getByText('Both online and in person')).toBeInTheDocument()
    expect(screen.getByText('Bible study')).toBeInTheDocument()
    expect(screen.getByText('Prayer')).toBeInTheDocument()
    expect(screen.getByText(/1 group in California/)).toBeInTheDocument()
  })

  it('offers all 50 states + DC plus an Online option, and mentions the invite code', async () => {
    mockList.mockResolvedValue([])
    render(await GroupDirectoryPage({ searchParams: Promise.resolve({}) }))

    const select = screen.getByLabelText('State') as HTMLSelectElement
    expect(select.options.length).toBe(51 + 2) // 50 states + DC, plus "All states" and "Online"
    expect(screen.getByRole('option', { name: 'Online' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Texas' })).toBeInTheDocument()
    expect(screen.getByText(/invite code/i)).toBeInTheDocument()
    expect(screen.getByText(/No groups are listed here yet/)).toBeInTheDocument()
    expect(mockList).toHaveBeenCalledWith(null)
  })

  it('ignores an invalid state and shows the unfiltered directory', async () => {
    mockList.mockResolvedValue([])
    render(await GroupDirectoryPage({ searchParams: Promise.resolve({ state: 'ZZ' }) }))
    expect(mockList).toHaveBeenCalledWith(null)
  })
})

describe('Footer', () => {
  it('links to the group directory', () => {
    render(<Footer />)
    const link = screen.getByRole('link', { name: 'Group Directory' })
    expect(link).toHaveAttribute('href', '/groups/directory')
  })
})
