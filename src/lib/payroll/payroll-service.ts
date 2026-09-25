import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import { sealJson, openJson } from '@/lib/payroll/crypto'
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
    // Tax location comes from residencyCountry (ISO-3166 alpha-2, always set and
    // non-PHI), not by parsing the contact address. The contact address is
    // sealed in users_phi and payroll does not need it.
    include: { user: { select: { residencyCountry: true } } }
  })
  
  if (!staff) throw new Error('Staff member not found')
  if (staff.status !== 'ACTIVE') {
    throw new Error(`Cannot process payroll for ${staff.status} staff`)
  }

  // Name and email for the payment recipient and confirmation email come from
  // the sealed identity record, not off User -- an operational read of one
  // employee's own identity, so a straight read rather than an audited reveal.
  const identity = await getIdentity(staff.userId)
  const employeeName = identity ? `${identity.firstName} ${identity.lastName}`.trim() : ''

  // 2. Calculate payroll components
  const grossSalary = Number(staff.salary)
  const deductions = await calculateTaxDeductions({
    grossSalary,
    taxInfo: staff.taxInfo ? openJson(staff.taxInfo) : null,
    location: staff.user.residencyCountry || 'US'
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
      deductions: sealJson(deductions),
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
        name: employeeName,
        account: staff.bankAccount ? openJson<string>(staff.bankAccount) : '',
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
      to: identity?.email ?? '',
      name: identity?.firstName ?? '',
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
    // Only staff.id is used below; the user record is fetched per-staff inside
    // processPayroll, so no User fields are joined here.
    select: { id: true }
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
      console.error(`Failed to process payroll for staff ${staff.id}:`, error)
    }
  }
  
  return {
    period: { start: periodStart, end: periodEnd },
    totalProcessed: results.filter(r => r.success).length,
    totalFailed: results.filter(r => !r.success).length,
    details: results
  }
}