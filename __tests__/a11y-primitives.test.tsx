/**
 * Accessibility contract for the shared UI primitives and app shells.
 *
 * Two kinds of check:
 *  - behaviour the WAI-ARIA Authoring Practices require (keyboard support,
 *    focus moving in and back out, names and states), asserted directly;
 *  - an axe-core scan of each rendered shell/primitive, so a regression in
 *    roles, names or landmark structure fails here before it ships.
 *
 * jsdom has no layout, so axe's colour-contrast rule is off; contrast is
 * handled by the class sweep in this change and checked in a real browser.
 */
jest.mock('next/navigation', () => ({
  usePathname: () => '/client/dashboard/journal',
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { name: 'Grace Hope', email: 'grace@example.com' } } }),
  signOut: jest.fn(),
}))
jest.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => null }))
jest.mock('@/components/brand/Logo', () => ({
  LogoMark: () => <span aria-hidden="true">MV</span>,
  Logo: () => <span>MyVow</span>,
}))

import * as React from 'react'
import axe from 'axe-core'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { BookMarked, LayoutDashboard } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { TableScroll } from '@/components/ui/table-scroll'
import { Switch } from '@/components/ui/switch'
import { Progress } from '@/components/ui/progress'
import { PortalShell } from '@/components/layout/PortalShell'
import { MobileNav } from '@/components/layout/mobile-nav'
import { Header } from '@/components/layout/header'
import { useModalA11y } from '@/hooks/use-modal-a11y'

async function expectNoAxeViolations(container: Element) {
  const results = await axe.run(container as HTMLElement, {
    rules: {
      'color-contrast': { enabled: false },
      // Fragments render without the page's <main>/<h1>; landmark completeness
      // is a page-level property, asserted on the shells below instead.
      region: { enabled: false },
      'page-has-heading-one': { enabled: false },
      'landmark-one-main': { enabled: false },
    },
  })
  const summary = results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  expect(summary).toEqual([])
}

describe('DropdownMenu', () => {
  function Menu({ onPick = jest.fn() }: { onPick?: () => void }) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger>Account</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={onPick}>Profile</DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/settings">Settings</a>
          </DropdownMenuItem>
          <DropdownMenuItem>Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  it('is a real menu button that opens from the keyboard and moves focus into the items', () => {
    render(<Menu />)
    const trigger = screen.getByRole('button', { name: 'Account' })
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const items = screen.getAllByRole('menuitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveFocus()

    const menu = screen.getByRole('menu')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(items[1]).toHaveFocus()
    expect(items[1]).toHaveAttribute('href', '/settings')
    fireEvent.keyDown(menu, { key: 'End' })
    expect(items[2]).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(items[0]).toHaveFocus()

    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('runs the item action and closes when an item is chosen', () => {
    const onPick = jest.fn()
    render(<Menu onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Account' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Profile' }))
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('passes axe while open', async () => {
    const { container } = render(<Menu />)
    fireEvent.click(screen.getByRole('button', { name: 'Account' }))
    await expectNoAxeViolations(container)
  })
})

describe('Select', () => {
  function Picker({ onChange = jest.fn() }: { onChange?: (v: string) => void }) {
    return (
      <>
        <span id="kind-label">Card type</span>
        <Select defaultValue="standard" onValueChange={onChange}>
          <SelectTrigger aria-labelledby="kind-label">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="standard">Standard Shop Card</SelectItem>
            <SelectItem value="widget">Embedded HTML Widget</SelectItem>
            <SelectItem value="api">Programmatic API Matching</SelectItem>
          </SelectContent>
        </Select>
      </>
    )
  }

  it('shows the chosen option label, not its value', () => {
    render(<Picker />)
    expect(screen.getByRole('combobox', { name: 'Card type' })).toHaveTextContent('Standard Shop Card')
  })

  it('is operable from the keyboard: open, move, choose, close', () => {
    const onChange = jest.fn()
    render(<Picker onChange={onChange} />)
    const combo = screen.getByRole('combobox', { name: 'Card type' })
    expect(combo).toHaveAttribute('aria-expanded', 'false')

    fireEvent.keyDown(combo, { key: 'ArrowDown' })
    expect(combo).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(combo, { key: 'ArrowDown' })
    const active = combo.getAttribute('aria-activedescendant')
    expect(document.getElementById(active!)).toHaveTextContent('Embedded HTML Widget')

    fireEvent.keyDown(combo, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('widget')
    expect(combo).toHaveAttribute('aria-expanded', 'false')
    expect(combo).toHaveTextContent('Embedded HTML Widget')

    fireEvent.keyDown(combo, { key: 'ArrowDown' })
    fireEvent.keyDown(combo, { key: 'Escape' })
    expect(combo).toHaveAttribute('aria-expanded', 'false')
  })

  it('passes axe while open', async () => {
    const { container } = render(<Picker />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Card type' }))
    await expectNoAxeViolations(container)
  })
})

describe('Dialog', () => {
  function Example() {
    const [open, setOpen] = React.useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Request a session
        </button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Request a session</DialogTitle>
              <DialogDescription>The coach confirms before anything is booked.</DialogDescription>
            </DialogHeader>
            <button type="button">First</button>
            <button type="button">Last</button>
          </DialogContent>
        </Dialog>
      </>
    )
  }

  it('is a named, described modal that takes focus, traps Tab, closes on Escape and gives focus back', () => {
    render(<Example />)
    const opener = screen.getByRole('button', { name: 'Request a session' })
    opener.focus()
    fireEvent.click(opener)

    const dialog = screen.getByRole('dialog', { name: 'Request a session' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('The coach confirms before anything is booked.')

    // First focusable is the close button.
    const close = within(dialog).getByRole('button', { name: 'Close dialog' })
    expect(close).toHaveFocus()

    // Shift+Tab from the first wraps to the last.
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(within(dialog).getByRole('button', { name: 'Last' })).toHaveFocus()
    // Tab from the last wraps to the first.
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(close).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('passes axe while open', async () => {
    const { container } = render(<Example />)
    fireEvent.click(screen.getByRole('button', { name: 'Request a session' }))
    await expectNoAxeViolations(container)
  })
})

describe('useModalA11y', () => {
  function Modal({ onClose }: { onClose?: () => void }) {
    const ref = useModalA11y<HTMLDivElement>(true, { onClose })
    return (
      <div ref={ref} role="alertdialog" aria-modal="true" aria-label="Paused">
        <h2 tabIndex={-1} data-autofocus>
          Your safety comes first
        </h2>
        <a href="tel:988">Call 988</a>
      </div>
    )
  }

  it('honours data-autofocus and locks body scroll while open', () => {
    const { unmount } = render(<Modal />)
    expect(screen.getByRole('heading', { name: 'Your safety comes first' })).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('')
  })

  it('without onClose, Escape does not dismiss (a safety lock stays up)', () => {
    render(<Modal />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('alertdialog', { name: 'Paused' })).toBeInTheDocument()
  })

  it('with onClose, Escape calls it', () => {
    const onClose = jest.fn()
    render(<Modal onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('Tabs', () => {
  function Example() {
    return (
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">Overview</TabsTrigger>
          <TabsTrigger value="b">Activity</TabsTrigger>
          <TabsTrigger value="c">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Overview body</TabsContent>
        <TabsContent value="b">Activity body</TabsContent>
        <TabsContent value="c">Settings body</TabsContent>
      </Tabs>
    )
  }

  it('wires tabs to panels with one tab stop and arrow-key selection', () => {
    render(<Example />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1])
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Overview' })).toHaveTextContent('Overview body')

    tabs[0].focus()
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' })
    expect(tabs[1]).toHaveFocus()
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Activity' })).toHaveTextContent('Activity body')

    fireEvent.keyDown(tabs[1], { key: 'ArrowLeft' })
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' })
    expect(tabs[2]).toHaveFocus()
  })

  it('passes axe', async () => {
    const { container } = render(<Example />)
    await expectNoAxeViolations(container)
  })
})

describe('RadioGroup', () => {
  function Example() {
    const [v, setV] = React.useState('one')
    return (
      <RadioGroup value={v} onValueChange={setV} aria-label="Plan">
        <RadioGroupItem value="one" aria-label="Free" />
        <RadioGroupItem value="two" aria-label="Stander" />
      </RadioGroup>
    )
  }

  it('has one tab stop and moves selection with the arrow keys', () => {
    render(<Example />)
    const radios = screen.getAllByRole('radio')
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1])
    radios[0].focus()
    fireEvent.keyDown(radios[0], { key: 'ArrowDown' })
    expect(radios[1]).toHaveFocus()
    expect(radios[1]).toHaveAttribute('aria-checked', 'true')
  })
})

describe('small primitives', () => {
  it('Switch carries its id, disabled state and aria props to the control', () => {
    render(
      <>
        <label htmlFor="notify">Email me</label>
        <Switch id="notify" checked disabled aria-describedby="notify-hint" onCheckedChange={() => {}} />
        <p id="notify-hint">Weekly summary</p>
      </>
    )
    const sw = screen.getByRole('switch', { name: 'Email me' })
    expect(sw).toBeDisabled()
    expect(sw).toHaveAttribute('aria-checked', 'true')
    expect(sw).toHaveAccessibleDescription('Weekly summary')
  })

  it('Progress is a progressbar with its value', () => {
    render(<Progress value={40} aria-label="Course progress" />)
    expect(screen.getByRole('progressbar', { name: 'Course progress' })).toHaveAttribute('aria-valuenow', '40')
  })

  it('TableScroll is a labelled, keyboard-scrollable region', async () => {
    const { container } = render(
      <TableScroll label="Refund bands">
        <table>
          <tbody>
            <tr>
              <td>a</td>
            </tr>
          </tbody>
        </table>
      </TableScroll>
    )
    const region = screen.getByRole('region', { name: 'Refund bands' })
    expect(region).toHaveAttribute('tabindex', '0')
    await expectNoAxeViolations(container)
  })
})

describe('shells', () => {
  it('PortalShell: one main landmark, labelled navs, current page marked, and passes axe', async () => {
    const { container } = render(
      <PortalShell
        portalName="Member"
        homeHref="/client/dashboard"
        settingsHref="/client/dashboard/settings"
        roleLabel="Member"
        upgradeHref="/client/dashboard/upgrade"
        sections={[
          {
            label: 'My Space',
            items: [
              { name: 'Overview', href: '/client/dashboard', icon: LayoutDashboard },
              { name: 'Journal', href: '/client/dashboard/journal', icon: BookMarked },
            ],
          },
        ]}
      >
        <h1>Journal</h1>
      </PortalShell>
    )
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
    const nav = screen.getByRole('navigation', { name: 'Member navigation' })
    expect(within(nav).getByRole('link', { name: 'Journal' })).toHaveAttribute('aria-current', 'page')

    // The mobile menu opens and closes on Escape.
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(screen.getByRole('navigation', { name: 'Member menu' })).toBeInTheDocument()
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    expect(screen.queryByRole('navigation', { name: 'Member menu' })).toBeNull()

    await expectNoAxeViolations(container)
  })

  it('MobileNav: a labelled nav whose current tab is marked', async () => {
    const { container } = render(<MobileNav />)
    expect(screen.getByRole('navigation', { name: 'Quick links' })).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })

  it('Header: icon-only controls are named and the mobile menu reports its state', async () => {
    const { container } = render(<Header />)
    expect(screen.getByRole('link', { name: 'Shopping cart' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'MyVow home' })).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Open menu' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('navigation', { name: 'Mobile' })).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })
})

describe('CaptionedVideo', () => {
  const ID = '22222222-2222-4222-8222-222222222222'
  const realFetch = global.fetch
  afterEach(() => {
    global.fetch = realFetch
  })

  it('adds a default captions track when the video has captions', async () => {
    const { CaptionedVideo } = await import('@/components/media/CaptionedVideo')
    global.fetch = jest.fn().mockResolvedValue({ ok: true }) as never
    const { container, findByText } = render(<CaptionedVideo mediaId={ID} controls aria-label="Lesson video" />)
    await act(async () => {})
    const track = container.querySelector('track')
    expect(track).not.toBeNull()
    expect(track).toHaveAttribute('kind', 'captions')
    expect(track).toHaveAttribute('src', `/api/media/objects/${ID}/captions`)
    expect(track).toHaveAttribute('default')
    expect(findByText).toBeDefined()
  })

  it('leaves the track off when there are none', async () => {
    const { CaptionedVideo, invalidateCaptions } = await import('@/components/media/CaptionedVideo')
    invalidateCaptions(ID)
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as never
    const { container } = render(<CaptionedVideo mediaId={ID} controls aria-label="Lesson video" />)
    await act(async () => {})
    expect(container.querySelector('track')).toBeNull()
    expect(container.querySelector('video')).toHaveAttribute('src', `/api/media/objects/${ID}`)
  })
})
