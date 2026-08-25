// Payroll calculation utilities

interface TaxDeductionParams {
  grossSalary: number | unknown
  taxInfo: any
  location: string
}

interface BenefitsParams {
  staffId: string
  periodStart: Date
  periodEnd: Date
}

interface Deductions {
  federalTax: number
  stateTax: number
  socialSecurity: number
  medicare: number
  insurance: number
  retirement: number
}

export async function calculateTaxDeductions({
  grossSalary,
  taxInfo,
  location
}: TaxDeductionParams): Promise<Deductions> {
  const salary = Number(grossSalary) || 0
  
  // Simplified tax calculation (in production, use actual tax tables)
  const federalRate = taxInfo?.federalRate ?? 0.22
  const stateRate = getStateRate(location)
  
  return {
    federalTax: salary * federalRate,
    stateTax: salary * stateRate,
    socialSecurity: salary * 0.062, // 6.2% up to limit
    medicare: salary * 0.0145, // 1.45%
    insurance: taxInfo?.insuranceDeduction ?? 0,
    retirement: taxInfo?.retirementContribution ?? (salary * 0.05) // 5% default 401k
  }
}

function getStateRate(location: string): number {
  // Simplified state tax rates
  const stateRates: Record<string, number> = {
    'CA': 0.093,
    'NY': 0.085,
    'TX': 0,
    'FL': 0,
    'WA': 0,
    'GA': 0.055,
    'PA': 0.0307,
  }
  return stateRates[location?.toUpperCase()] ?? 0.05
}

export async function calculateBenefits({
  staffId,
  periodStart,
  periodEnd
}: BenefitsParams): Promise<{ additions: number; deductions: number }> {
  // In a real system, this would fetch bonuses, overtime, reimbursements, etc.
  // For now, return defaults
  return {
    additions: 0, // bonuses, overtime, reimbursements
    deductions: 0 // additional benefit deductions
  }
}

interface PaymentRecipient {
  name: string
  account: any
  amount: number | unknown
  currency: string
}

interface PaymentParams {
  recipient: PaymentRecipient
  reference: string
  description: string
}

export async function initiatePayment(params: PaymentParams): Promise<{ transactionId: string; status: string }> {
  // In production, integrate with payment gateway (e.g., Stripe Connect, Wise, PayPal)
  // For now, simulate successful payment
  console.log('Processing payment:', params.description, 'Amount:', params.recipient.amount)
  
  return {
    transactionId: `PAY-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    status: 'completed'
  }
}
