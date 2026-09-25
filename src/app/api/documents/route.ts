import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency, formatDate } from '@/lib/utils'
import { getIdentity } from '@/lib/identity'

function generatePayrollHTML(record: any, employeeName: string) {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Pay Stub</title>
<style>
  body { font-family: 'Helvetica', sans-serif; max-width: 800px; margin: 0 auto; padding: 40px; }
  .header { text-align: center; border-bottom: 3px solid #2563eb; padding-bottom: 20px; margin-bottom: 30px; }
  .header h1 { color: #2563eb; }
  .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 24px; margin: 20px 0; }
  .row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #e2e8f0; }
  .row:last-child { border: none; }
  .total { font-size: 20px; font-weight: bold; color: #2563eb; }
</style></head><body>
  <div class="header"><h1>MyVow</h1><p>Pay Stub</p></div>
  <div class="box">
    <div class="row"><span>Employee</span><span>${employeeName}</span></div>
    <div class="row"><span>Period</span><span>${formatDate(record.periodStart)} - ${formatDate(record.periodEnd)}</span></div>
    <div class="row"><span>Gross Salary</span><span>${formatCurrency(Number(record.grossSalary))}</span></div>
    <div class="row"><span>Deductions</span><span>${formatCurrency(Number(record.grossSalary) - Number(record.netSalary))}</span></div>
    <div class="row"><span class="total">Net Pay</span><span class="total">${formatCurrency(Number(record.netSalary))}</span></div>
  </div>
  <div style="margin-top: 40px; font-size: 12px; color: #999; text-align: center;">
    <p>Restoring homes, one vow at a time | Confidential</p>
  </div>
</body></html>`
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(request.url)
  const type = searchParams.get('type')
  const id = searchParams.get('id')

  if (!type || !id) return NextResponse.json({ error: 'Missing type or id' }, { status: 400 })

  if (type === 'pay-stub') {
    const record = await prisma.payrollRecord.findUnique({
      where: { id },
      include: { staff: { select: { userId: true } } },
    })
    if (!record) return NextResponse.json({ error: 'Record not found' }, { status: 404 })

    // The employee's name for their own pay stub is an operational, single-
    // subject read of a specific person's identity -- like the account export,
    // it goes through getIdentity, not the audited list reveal.
    const identity = record.staff?.userId ? await getIdentity(record.staff.userId) : null
    const employeeName = identity ? `${identity.firstName} ${identity.lastName}`.trim() : ''

    const html = generatePayrollHTML(record, employeeName)
    return new NextResponse(html, {
      headers: { 'Content-Type': 'text/html', 'Content-Disposition': `inline; filename="paystub-${id.slice(0, 8)}.html"` },
    })
  }

  return NextResponse.json({ error: 'Invalid document type' }, { status: 400 })
}
