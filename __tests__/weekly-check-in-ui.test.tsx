jest.mock('@/app/actions/journal', () => ({ saveWeeklyCheckInAction: jest.fn() }))

import { act, fireEvent, render, screen } from '@testing-library/react'
import { WeeklyCheckIn } from '@/components/journal/WeeklyCheckIn'
import type { CheckInView } from '@/lib/weekly-check-in-shared'

const DIMENSIONS = ['Emotional stability', 'Boundary consistency', 'Communication', 'Prayer and scripture', 'Hope']

function view(weekStart: string, n: number, note = ''): CheckInView {
  return {
    id: weekStart,
    weekStart,
    emotionalStability: n,
    boundaryConsistency: n,
    communication: n,
    spiritualPractice: n,
    hope: n,
    note,
    updatedAt: `${weekStart}T10:00:00.000Z`,
  }
}

function rateAll(n: number) {
  for (const d of DIMENSIONS) fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${d}: ${n} `) }))
}

describe('WeeklyCheckIn', () => {
  it('the start button opens the form, and saving needs every area rated', async () => {
    const save = jest.fn().mockResolvedValue({ ok: true, checkIn: view('2026-09-28', 4, 'steady') })
    render(<WeeklyCheckIn initial={[]} currentWeekStart="2026-09-28" save={save} />)

    fireEvent.click(screen.getByRole('button', { name: 'Start Progress Check-In' }))
    const submit = screen.getByRole('button', { name: 'Save Check-In' })
    expect(submit).toBeDisabled()

    rateAll(4)
    fireEvent.change(screen.getByLabelText(/Anything you want to remember/), { target: { value: 'steady' } })
    expect(submit).not.toBeDisabled()
    await act(async () => {
      fireEvent.click(submit)
    })

    expect(save).toHaveBeenCalledWith({
      emotionalStability: 4,
      boundaryConsistency: 4,
      communication: 4,
      spiritualPractice: 4,
      hope: 4,
      note: 'steady',
    })
    expect(screen.getByRole('status')).toHaveTextContent('Check-in saved')
    expect(screen.getByText('This week: 4 / 5 overall')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Update This Week's Check-In" })).toBeInTheDocument()
  })

  it('pre-fills an existing check-in for this week and shows the error on failure', async () => {
    const save = jest.fn().mockResolvedValue({ ok: false, error: 'We could not save your check-in. Please try again.' })
    render(
      <WeeklyCheckIn initial={[view('2026-09-28', 3, 'hard week'), view('2026-09-21', 2)]} currentWeekStart="2026-09-28" save={save} />
    )
    expect(screen.getByLabelText('Recent weeks')).toBeInTheDocument()
    expect(screen.getAllByLabelText('up from last check-in')).toHaveLength(5)

    fireEvent.click(screen.getByRole('button', { name: "Update This Week's Check-In" }))
    expect(screen.getByRole('radio', { name: /^Hope: 3 / })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByLabelText(/Anything you want to remember/)).toHaveValue('hard week')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save Check-In' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent('could not save')
    // Still in the form so nothing typed is lost.
    expect(screen.getByRole('button', { name: 'Save Check-In' })).toBeInTheDocument()
  })

  it('cancel returns to the summary without saving', () => {
    const save = jest.fn()
    render(<WeeklyCheckIn initial={[]} currentWeekStart="2026-09-28" save={save} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start Progress Check-In' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Start Progress Check-In' })).toBeInTheDocument()
  })
})
