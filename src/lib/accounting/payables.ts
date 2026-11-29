import { round2 } from "../utils";

/**
 * الذمم الدائنة مشتقة دائماً: لا يوجد رصيد قابل للتعديل في صف المورد أو الفاتورة.
 * سند الدفع الملغي (مع قيده العكسي) لا يُخصم من الرصيد.
 */
export type PayableInvoice = {
  id: string;
  supplierId: string;
  status: string;
  total: number;
};

export type PayableVoucher = {
  supplierInvoiceId: string | null;
  status: string;
  amount: number;
};

export function invoiceBalance(
  invoice: PayableInvoice,
  vouchers: PayableVoucher[],
): number {
  if (invoice.status !== "POSTED") return 0;
  const paid = vouchers
    .filter((voucher) => voucher.supplierInvoiceId === invoice.id && voucher.status === "POSTED")
    .reduce((sum, voucher) => sum + round2(Number(voucher.amount)), 0);
  return round2(Math.max(0, round2(Number(invoice.total)) - round2(paid)));
}

export function payableSummary(
  supplierId: string,
  invoices: PayableInvoice[],
  vouchers: PayableVoucher[],
) {
  const own = invoices.filter((invoice) => invoice.supplierId === supplierId);
  const balance = round2(own.reduce((sum, invoice) => sum + invoiceBalance(invoice, vouchers), 0));
  const invoiceTotal = round2(
    own.filter((invoice) => invoice.status === "POSTED")
      .reduce((sum, invoice) => sum + round2(Number(invoice.total)), 0),
  );
  return {
    supplierId,
    invoiceTotal,
    paidTotal: round2(Math.max(0, invoiceTotal - balance)),
    balance,
  };
}
