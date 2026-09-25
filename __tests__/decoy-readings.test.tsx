import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { DecoyReadings } from '@/components/chatrestore/DecoyReadings'

describe('DecoyReadings Safe-Room Component', () => {
  it('covers the entire screen with an unremarkable parish banner', () => {
    render(<DecoyReadings />)
    const root = screen.getByTestId('decoy-readings-root')
    expect(root.className).toMatch(/fixed/)
    expect(root.className).toMatch(/inset-0/)
    expect(root.className).toMatch(/z-\[100\]/)
    expect(screen.getByText(/Daily Scripture & Parish Calendar/i)).toBeInTheDocument()
  })

  it('renders no references to counseling, divorce, or MyVow', () => {
    render(<DecoyReadings />)
    const text = document.body.textContent || ''
    expect(text).not.toMatch(/chatrestore/i)
    expect(text).not.toMatch(/counseling/i)
    expect(text).not.toMatch(/myvow/i)
    expect(text).not.toMatch(/divorce/i)
  })

  it('allows switching between Bible Study, Parish Calendar, and Study Notes tabs', () => {
    render(<DecoyReadings />)

    // Initially in Bible study view
    expect(screen.getByText(/Today's Reading Checklist/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /The Lord is My Shepherd/i })).toBeInTheDocument()

    // Switch to Parish Calendar
    fireEvent.click(screen.getByRole('button', { name: /Parish Calendar/i }))
    expect(screen.getByRole('heading', { name: /Parish Weekly Calendar/i })).toBeInTheDocument()
    expect(screen.getByText(/Midweek Scripture Study/i)).toBeInTheDocument()

    // Switch to Study Notes
    fireEvent.click(screen.getByRole('button', { name: /Study Notes/i }))
    expect(screen.getByRole('heading', { name: /Personal Devotional Journal/i })).toBeInTheDocument()
  })

  it('allows selecting different scripture passages in Bible study view', () => {
    render(<DecoyReadings />)
    // Click on 1 Corinthians 13
    const corinthiansButton = screen.getByText(/1 Corinthians 13:4-7/i)
    fireEvent.click(corinthiansButton)
    expect(screen.getByText(/The Excellence of Charity/i)).toBeInTheDocument()
    expect(screen.getByText(/Charity suffereth long/i)).toBeInTheDocument()
  })
})
