import { prisma } from '@/lib/prisma'
import { encryptData, decryptData } from '@/lib/encryption'
import { calculateTaxDeductions, calculateBenefits, initiatePayment } from '@/lib/payroll/calculations'
import { sendPaymentConfirmation } from '@/lib/email'

interface ProcessPayrollParams {
  staffId: string
  periodStart: Date
  periodEnd: Date
  approvedBy: string
  notes?: string
}

export async function processPayroll({
  staffId,
  periodStart,
  periodEnd,
  approvedBy,
  notes
}: ProcessPayrollParams) {
  // 1. Fetch staff details with encrypted bank info
  const staff = await prisma.staff.findUnique({
    where: { id: staffId },
    include: { user: true }
  })
  
  if (!staff) throw new Error('Staff member not found')
  if (staff.status !== 'ACTIVE') {
    throw new Error(`Cannot process payroll for ${staff.status} staff`)
  }

  // 2. Calculate payroll components
  const grossSalary = Number(staff.salary)
  const deductions = await calculateTaxDeductions({
    grossSalary,
    taxInfo: staff.taxInfo ? decryptData(String(staff.taxInfo)) : null,
    location: (staff.user.address as any)?.country || 'US'
  })
  
  const benefits = await calculateBenefits({
    staffId,
    periodStart,
    periodEnd
  })
  
  const netSalary = grossSalary 
    - Object.values(deductions).reduce((a: number, b) => a + (b as number), 0)
    + benefits.additions
    - benefits.deductions

  // 3. Create payroll record
  const payrollRecord = await prisma.payrollRecord.create({
    data: {
      staffId,
      periodStart,
      periodEnd,
      grossSalary,
      deductions: encryptData(deductions),
      netSalary,
      status: 'APPROVED',
      approvedBy,
      notes: notes || `Payroll processed for ${periodStart.toLocaleDateString()} - ${periodEnd.toLocaleDateString()}`
    }
  })

  // 4. Process payment (integrate with payment gateway)
  try {
    const paymentResult = await initiatePayment({
      recipient: {
        name: `${staff.user.firstName} ${staff.user.lastName}`,
        account: decryptData(String(staff.bankAccount ?? '')),
        amount: netSalary,
        currency: 'USD'
      },
      reference: payrollRecord.id,
      description: `Salary Payment - ${periodStart.toLocaleDateString()}`
    })
    
    // 5. Update record with payment details
    await prisma.payrollRecord.update({
      where: { id: payrollRecord.id },
      data: {
        paymentDate: new Date(),
        paymentMethod: 'BANK_TRANSFER',
        status: 'PAID'
      }
    })
    
    // 6. Send confirmation email
    await sendPaymentConfirmation({
      to: staff.user.email,
      name: staff.user.firstName,
      period: `${periodStart.toLocaleDateString()} - ${periodEnd.toLocaleDateString()}`,
      gross: grossSalary,
      net: netSalary,
      deductions: deductions
    })
    
    return { success: true, payrollRecord, paymentResult }
    
  } catch (paymentError: any) {
    console.error('Payment processing failed:', paymentError)
    
    // Update status to failed for manual review
    await prisma.payrollRecord.update({
      where: { id: payrollRecord.id },
      data: { status: 'FAILED' }
    })
    
    throw new Error(`Payment failed: ${paymentError?.message ?? 'Unknown error'}. Record created for manual processing.`)
  }
}

// Batch process for monthly payroll
export async function processMonthlyPayroll(month: number, year: number, approvedBy: string) {
  const periodStart = new Date(year, month - 1, 1)
  const periodEnd = new Date(year, month, 0)
  
  const activeStaff = await prisma.staff.findMany({
    where: {
      status: 'ACTIVE',
      paymentSchedule: 'MONTHLY'
    },
    include: { user: true }
  })
  
  const results = []
  
  for (const staff of activeStaff) {
    try {
      const result = await processPayroll({
        staffId: staff.id,
        periodStart,
        periodEnd,
        approvedBy,
        notes: `Automated monthly payroll - ${periodStart.toLocaleString('default', { month: 'long', year: 'numeric' })}`
      })
      results.push({ staffId: staff.id, success: true, result })
    } catch (error: any) {
      results.push({ staffId: staff.id, success: false, error: error?.message ?? 'Unknown error' })
      console.error(`Failed to process payroll for ${staff.user.email}:`, error)
    }
  }
  
  return {
    period: { start: periodStart, end: periodEnd },
    totalProcessed: results.filter(r => r.success).length,
    totalFailed: results.filter(r => !r.success).length,
    details: results
  }
}