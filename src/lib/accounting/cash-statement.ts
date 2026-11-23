import type {
  PaymentMethod,
  Prisma,
  VoucherAccountKind,
  VoucherType,
} from "@prisma/client";
import { round2 } from "../utils";

/**
 * كشف الصندوق/البنك. pure helpers هنا لا تفتح قاعدة البيانات، لذلك يمكن اختبارها
 * مباشرة؛ Reader الخاص بـ Prisma يُحمَّل عند أول استدعاء فقط.
 */

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_STATEMENT_ROWS = 2000;

export type CashStatementFilters = {
  branchId?: string;
  userId?: string;
  accountKind?: VoucherAccountKind;
  from?: string;
  to?: string;
};

export type CashDirection = "IN" | "OUT";

export type CashStatementEntry = {
  id: string;
  source: "VOUCHER" | "INVOICE";
  reference: string;
  date: string;
  at: string;
  accountKind: VoucherAccountKind;
  direction: CashDirection;
  amount: number;
  signedAmount: number;
  partyName: string;
  description: string;
  branchId: string | null;
  branchName: string | null;
  userId: string | null;
  userName: string | null;
  method: PaymentMethod | null;
  voucherType: VoucherType | null;
  invoiceId: string | null;
};

export type CashStatement = {
  filters: CashStatementFilters;
  opening: number;
  inflow: number;
  outflow: number;
  net: number;
  closing: number;
  entries: CashStatementEntry[];
  totalCount: number;
  truncated: boolean;
};

type NumericLike = number | string | { toNumber(): number } | null | undefined;

function toNumber(value: NumericLike): number {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value) || 0;
  if (typeof value === "object" && "toNumber" in value) return value.toNumber();
  return 0;
}

/** تحويل يوم صالح `YYYY-MM-DD` إلى طابع UTC. `endOfDay=true` يعني آخر لحظة في اليوم. */
export function parseCashDay(value: string | undefined, endOfDay = false): Date | undefined {
  if (!value) return undefined;
  if (!DAY_PATTERN.test(value)) throw new Error("CASH_STATEMENT_INVALID_DATE");
  const time = endOfDay ? "23:59:59.999" : "00:00:00.000";
  const date = new Date(`${value}T${time}Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error("CASH_STATEMENT_INVALID_DATE");
  }
  return date;
}

/**
 * مدفوعات الفاتورة تُصنَّف من وسيلة الدفع حتى ظهور ربط صريح بين وسيلة الدفع والحساب.
 * البطاقة وApple Pay وOTHER مستبعدة عمداً بدل تخمين مصدرها.
 */
export function invoicePaymentAccountKind(method: PaymentMethod): VoucherAccountKind | null {
  if (method === "CASH") return "CASH";
  if (method === "BANK_TRANSFER") return "BANK";
  return null;
}

export function cashDirection(type: VoucherType): CashDirection {
  return type === "RECEIPT" ? "IN" : "OUT";
}

export function signedCashAmount(type: VoucherType, amount: number): number {
  const value = round2(Number(amount));
  return type === "RECEIPT" ? value : round2(-value);
}

export function sumCashMovements(
  movements: Array<{ direction: CashDirection; amount: number }>,
): number {
  return round2(
    movements.reduce(
      (sum, movement) =>
        sum + (movement.direction === "IN" ? Number(movement.amount) : -Number(movement.amount)),
      0,
    ),
  );
}

export function cashTotals(opening: number, inflow: number, outflow: number) {
  const net = round2(round2(inflow) - round2(outflow));
  return {
    opening: round2(opening),
    inflow: round2(inflow),
    outflow: round2(outflow),
    net,
    closing: round2(round2(opening) + net),
  };
}

function methodsForAccountKind(accountKind: VoucherAccountKind | undefined): PaymentMethod[] {
  if (accountKind === "CASH") return ["CASH"];
  if (accountKind === "BANK") return ["BANK_TRANSFER"];
  return ["CASH", "BANK_TRANSFER"];
}

type DateRange = { lt?: Date; gte?: Date; lte?: Date };

function voucherWhere(
  tenantId: string,
  filters: CashStatementFilters,
  range: DateRange = {},
): Prisma.VoucherWhereInput {
  return {
    tenantId,
    status: "POSTED",
    ...(filters.branchId ? { branchId: filters.branchId } : {}),
    ...(filters.userId ? { createdById: filters.userId } : {}),
    ...(filters.accountKind ? { accountKind: filters.accountKind } : {}),
    ...(Object.keys(range).length ? { date: range } : {}),
  };
}

function invoicePaymentWhere(
  tenantId: string,
  filters: CashStatementFilters,
  range: DateRange = {},
): Prisma.InvoicePaymentWhereInput {
  return {
    method: { in: methodsForAccountKind(filters.accountKind) },
    ...(Object.keys(range).length ? { paidAt: range } : {}),
    invoice: {
      tenantId,
      // إشعارات الدائن/المدين تحتاج معالجة استرداد مستقلة قبل إدراجها في الكشف.
      type: { in: ["SIMPLIFIED", "STANDARD"] },
      status: { notIn: ["DRAFT", "CANCELLED"] },
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.userId ? { cashierId: filters.userId } : {}),
    },
  };
}

async function loadPrisma() {
  const { prisma } = await import("../prisma");
  return prisma;
}

function voucherGroupSums(
  groups: Array<{
    type: VoucherType;
    _sum: { amount: NumericLike };
    _count: { _all: number };
  }>,
) {
  return groups.reduce(
    (acc, group) => {
      const amount = toNumber(group._sum.amount);
      if (group.type === "RECEIPT") acc.inflow = round2(acc.inflow + amount);
      if (group.type === "PAYMENT") acc.outflow = round2(acc.outflow + amount);
      acc.count += group._count?._all ?? 0;
      return acc;
    },
    { inflow: 0, outflow: 0, count: 0 },
  );
}

/** يبني كشفاً محدداً بالمؤسسة والفرع والمستخدم ونوع المصدر والنطاق الزمني. */
export async function buildCashStatement(
  tenantId: string,
  filters: CashStatementFilters = {},
): Promise<CashStatement> {
  const from = parseCashDay(filters.from);
  const to = parseCashDay(filters.to, true);
  if (from && to && from > to) throw new Error("CASH_STATEMENT_INVALID_DATE");

  const prisma = await loadPrisma();
  const openingRange: DateRange = from ? { lt: from } : {};
  const periodRange: DateRange = {
    ...(from ? { gte: from } : {}),
    ...(to ? { lte: to } : {}),
  };

  const [openingVouchers, openingPayments, periodVouchers, periodPayments] = await Promise.all([
    prisma.voucher.groupBy({
      by: ["type"],
      where: voucherWhere(tenantId, filters, openingRange),
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.invoicePayment.aggregate({
      where: invoicePaymentWhere(tenantId, filters, openingRange),
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.voucher.groupBy({
      by: ["type"],
      where: voucherWhere(tenantId, filters, periodRange),
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.invoicePayment.aggregate({
      where: invoicePaymentWhere(tenantId, filters, periodRange),
      _sum: { amount: true },
      _count: { _all: true },
    }),
  ]);

  const openingVoucherTotals = voucherGroupSums(openingVouchers);
  const periodVoucherTotals = voucherGroupSums(periodVouchers);
  const openingInvoiceInflow = toNumber(openingPayments._sum.amount);
  const periodInvoiceInflow = toNumber(periodPayments._sum.amount);

  const totals = cashTotals(
    sumCashMovements([
      { direction: "IN", amount: openingVoucherTotals.inflow },
      { direction: "OUT", amount: openingVoucherTotals.outflow },
      { direction: "IN", amount: openingInvoiceInflow },
    ]),
    periodVoucherTotals.inflow + periodInvoiceInflow,
    periodVoucherTotals.outflow,
  );

  const [voucherRows, paymentRows] = await Promise.all([
    prisma.voucher.findMany({
      where: voucherWhere(tenantId, filters, periodRange),
      include: {
        branch: { select: { id: true, name: true, nameAr: true } },
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      take: MAX_STATEMENT_ROWS,
    }),
    prisma.invoicePayment.findMany({
      where: invoicePaymentWhere(tenantId, filters, periodRange),
      include: {
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            buyerName: true,
            branch: { select: { id: true, name: true, nameAr: true } },
            cashier: { select: { id: true, name: true } },
            customer: { select: { name: true, nameAr: true } },
          },
        },
      },
      orderBy: { paidAt: "asc" },
      take: MAX_STATEMENT_ROWS,
    }),
  ]);

  const voucherEntries: CashStatementEntry[] = voucherRows.map((voucher) => {
    const amount = toNumber(voucher.amount);
    const direction = cashDirection(voucher.type);
    return {
      id: voucher.id,
      source: "VOUCHER",
      reference: voucher.number,
      date: voucher.date.toISOString().slice(0, 10),
      at: voucher.date.toISOString(),
      accountKind: voucher.accountKind,
      direction,
      amount: round2(amount),
      signedAmount: signedCashAmount(voucher.type, amount),
      partyName: voucher.partyName,
      description:
        voucher.description ||
        (voucher.type === "RECEIPT" ? "سند قبض" : "سند صرف"),
      branchId: voucher.branchId,
      branchName: voucher.branch?.nameAr ?? voucher.branch?.name ?? null,
      userId: voucher.createdById,
      userName: voucher.createdBy?.name ?? null,
      method: voucher.method,
      voucherType: voucher.type,
      invoiceId: null,
    };
  });

  const paymentEntries: CashStatementEntry[] = paymentRows.flatMap((payment) => {
    const accountKind = invoicePaymentAccountKind(payment.method);
    if (!accountKind) return [];
    const invoice = payment.invoice;
    const amount = toNumber(payment.amount);
    return [
      {
        id: payment.id,
        source: "INVOICE",
        reference: payment.reference || invoice.invoiceNumber,
        date: payment.paidAt.toISOString().slice(0, 10),
        at: payment.paidAt.toISOString(),
        accountKind,
        direction: "IN" as const,
        amount: round2(amount),
        signedAmount: round2(amount),
        partyName:
          invoice.buyerName ||
          invoice.customer?.nameAr ||
          invoice.customer?.name ||
          "عميل نقدي",
        description: `تحصيل فاتورة ${invoice.invoiceNumber}`,
        branchId: invoice.branch?.id ?? null,
        branchName: invoice.branch?.nameAr ?? invoice.branch?.name ?? null,
        userId: invoice.cashier?.id ?? null,
        userName: invoice.cashier?.name ?? null,
        method: payment.method,
        voucherType: null,
        invoiceId: invoice.id,
      },
    ];
  });

  const entries = [...voucherEntries, ...paymentEntries].sort((a, b) =>
    a.at === b.at ? a.reference.localeCompare(b.reference) : a.at.localeCompare(b.at),
  );

  const totalCount = periodVoucherTotals.count + (periodPayments._count?._all ?? 0);

  return {
    filters,
    ...totals,
    entries,
    totalCount,
    truncated:
      voucherRows.length < periodVoucherTotals.count ||
      paymentRows.length < (periodPayments._count?._all ?? 0),
  };
}
