'use client'

import { useState, useEffect, useCallback } from 'react'

interface StaffMember {
  id: string
  employeeId: string
  department: string
  position: string
  hireDate: string
  salary: number
  status: string
  user: { firstName: string; lastName: string; email: string; avatar?: string }
  payrollRecords: Array<{ id: string; netSalary: number; periodEnd: string; status: string }>
}

export function useStaff() {
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchStaff = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/staff')
      if (!res.ok) throw new Error('Failed to fetch staff')
      const data = await res.json()
      setStaff(data.staff)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchStaff() }, [fetchStaff])

  return { staff, loading, error, refetch: fetchStaff }
}
