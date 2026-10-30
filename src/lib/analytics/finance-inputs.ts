/**
 * Entering the finance inputs, and measuring burn from what was entered.
 *
 * `finance-metrics.ts` computes the seven FinanceReport figures. Most of its
 * inputs come out of existing tables. The ones that cannot -- the cloud bill,
 * the inference bill, ad spend, tooling, professional services, and the bank
 * balance -- live here, in two tables an administrator fills in:
 *
 *   finance_input_sets       what we expect to spend each month, versioned
 *   cash_position_snapshots  what the bank actually held on a date
 *
 * The split is the whole point. Summing expected costs tells you what burn
 * SHOULD be; the drop between two bank readings tells you what it WAS. Both
 * are reported, and the variance between them is the signal -- it says an
 * assumption has drifted from reality. A single hardcoded constant could not
 * say that, which is why burn rate needed entry and not just arithmetic.
 *
 * This module is entry and persistence only. The arithmetic that turns these
 * readings into a burn rate is `measureBurnFromSnapshots` in
 * `finance-metrics.ts`, beside the derived figure it is compared against --
 * and the import only runs one way, so the two files cannot cycle.
 *
 * Nothing here throws when the tables are empty. A fresh install reports burn
 * from the code defaults in `FINANCE_ASSUMPTIONS` and says so on the page,
 * rather than showing a broken report until somebody fills a form in.
 */

import { prisma } from '@/lib/prisma'
import {
  FINANCE_ASSUMPTIONS,
  type CashSnapshot,
  type FinanceAssumptions,
} from '@/lib/analytics/finance-metrics'

/** Micro-dollars per dollar: inference costs a fraction of a cent. */
const MICROS_PER_DOLLAR = 1_000_000

/* ===========================================================================
   WHAT AN ADMINISTRATOR TYPES
   ===========================================================================
   Dollars and percentages, because that is what a bank statement and an
   invoice are written in. The conversion to cents, micros and basis points
   happens at the boundary, once, here -- not in the form and not in the
   engine. */

export interface FinanceInputDraft {
  cashOnHand: number
  monthlyInfrastructure: number
  monthlyTooling: number
  monthlyMarketingSpend: number
  monthlyProfessionalServices: number
  aiCostPerConversation: number
  /** A percentage as typed: 30 means 30%, not 0.3. */
  payrollSalesMarketingSharePercent: number
  physicalGoodsCogsRatioPercent: number
  supplierPaymentTermDays: number
}

/** The stored row, as the engine and the page want to read it. */
export interface StoredFinanceInputs {
  assumptions: FinanceAssumptions
  /** Null when nothing has been entered and the code defaults are in force. */
  source: {
    id: string
    effectiveFrom: Date
    changedByUserId: string | null
    note: string | null
  } | null
}

export function draftToColumns(draft: FinanceInputDraft) {
  return {
    cashOnHandCents: Math.round(draft.cashOnHand * 100),
    monthlyInfrastructureCents: Math.round(draft.monthlyInfrastructure * 100),
    monthlyToolingCents: Math.round(draft.monthlyTooling * 100),
    monthlyMarketingSpendCents: Math.round(draft.monthlyMarketingSpend * 100),
    monthlyProfessionalServicesCents: Math.round(draft.monthlyProfessionalServices * 100),
    aiCostPerConversationMicros: Math.round(draft.aiCostPerConversation * MICROS_PER_DOLLAR),
    payrollSalesMarketingShareBps: Math.round(draft.payrollSalesMarketingSharePercent * 100),
    physicalGoodsCogsRatioBps: Math.round(draft.physicalGoodsCogsRatioPercent * 100),
    supplierPaymentTermDays: Math.round(draft.supplierPaymentTermDays),
  }
}

/** The inverse, for prefilling the form with what is currently in force. */
export function assumptionsToDraft(a: FinanceAssumptions): FinanceInputDraft {
  return {
    cashOnHand: a.cashOnHand,
    monthlyInfrastructure: a.monthlyInfrastructure,
    monthlyTooling: a.monthlyTooling,
    monthlyMarketingSpend: a.monthlyMarketingSpend,
    monthlyProfessionalServices: a.monthlyProfessionalServices,
    aiCostPerConversation: a.aiCostPerConversation,
    payrollSalesMarketingSharePercent: a.payrollSalesMarketingShare * 100,
    physicalGoodsCogsRatioPercent: a.physicalGoodsCogsRatio * 100,
    supplierPaymentTermDays: a.supplierPaymentTermDays,
  }
}

interface FinanceInputRow {
  cashOnHandCents: number
  monthlyInfrastructureCents: number
  monthlyToolingCents: number
  monthlyMarketingSpendCents: number
  monthlyProfessionalServicesCents: number
  aiCostPerConversationMicros: number
  payrollSalesMarketingShareBps: number
  physicalGoodsCogsRatioBps: number
  supplierPaymentTermDays: number
}

export function rowToAssumptions(row: FinanceInputRow): FinanceAssumptions {
  return {
    cashOnHand: row.cashOnHandCents / 100,
    monthlyInfrastructure: row.monthlyInfrastructureCents / 100,
    monthlyTooling: row.monthlyToolingCents / 100,
    monthlyMarketingSpend: row.monthlyMarketingSpendCents / 100,
    monthlyProfessionalServices: row.monthlyProfessionalServicesCents / 100,
    aiCostPerConversation: row.aiCostPerConversationMicros / MICROS_PER_DOLLAR,
    payrollSalesMarketingShare: row.payrollSalesMarketingShareBps / 10_000,
    physicalGoodsCogsRatio: row.physicalGoodsCogsRatioBps / 10_000,
    supplierPaymentTermDays: row.supplierPaymentTermDays,
  }
}

/* ===========================================================================
   READING
   =========================================================================== */

/**
 * The inputs in force, or the code defaults when nothing has been entered.
 *
 * The caller is told which through `source`, so the page can say "these are
 * the built-in defaults, nobody has entered yours yet" instead of presenting
 * a placeholder as a finance figure.
 */
export async function loadFinanceInputs(): Promise<StoredFinanceInputs> {
  const row = await prisma.financeInputSet.findFirst({
    where: { retiredAt: null },
    orderBy: { effectiveFrom: 'desc' },
  })

  if (!row) return { assumptions: FINANCE_ASSUMPTIONS, source: null }

  return {
    assumptions: rowToAssumptions(row),
    source: {
      id: row.id,
      effectiveFrom: row.effectiveFrom,
      changedByUserId: row.changedByUserId,
      note: row.note,
    },
  }
}

/**
 * Readings from the window, plus the last one before it.
 *
 * The earlier reading is what makes the window measurable at all: a 30-day
 * window with one reading inside it has nothing to subtract from, and the
 * balance a month before the window opened is exactly the missing operand.
 */
export async function loadCashSnapshots(params: {
  startDate: Date
  endDate: Date
}): Promise<CashSnapshot[]> {
  const select = {
    id: true,
    observedOn: true,
    cashOnHandCents: true,
    note: true,
  } as const

  const [inWindow, preceding] = await Promise.all([
    prisma.cashPositionSnapshot.findMany({
      where: { observedOn: { gte: params.startDate, lte: params.endDate } },
      orderBy: { observedOn: 'asc' },
      select,
    }),
    prisma.cashPositionSnapshot.findFirst({
      where: { observedOn: { lt: params.startDate } },
      orderBy: { observedOn: 'desc' },
      select,
    }),
  ])

  return preceding ? [preceding, ...inWindow] : inWindow
}

/** The most recent reading of any age, for runway when the window is quiet. */
export async function loadLatestCashSnapshot(): Promise<CashSnapshot | null> {
  return prisma.cashPositionSnapshot.findFirst({
    orderBy: { observedOn: 'desc' },
    select: { id: true, observedOn: true, cashOnHandCents: true, note: true },
  })
}
