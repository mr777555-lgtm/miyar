import type { Prisma } from "@prisma/client";

/**
 * عدّاد أرقام المستندات لكل شركة/سنة.
 *
 * المشكلة التي يعالجها: العدّاد كان يُحسب بـ `count + 1` داخل معاملة، وهو غير ذري
 * تحت الطلبات المتزامنة، كما أن رقم الفاتورة/القيد كان مشتقاً من ICV الخاص بالفرع
 * فيتكرر بين فروع الشركة الواحدة. هنا نستخدم قفل استشارة داخل المعاملة
 * (pg_advisory_xact_lock) ثم نزيد قيمة مخزّنة في Setting ذرياً.
 */
export type SequenceKind = "quotation" | "salesOrder" | "purchaseOrder" | "invoice" | "supplierInvoice" | "journal" | "posSession";

const PREFIX: Record<SequenceKind, string> = {
  quotation: "QUO",
  salesOrder: "SO",
  purchaseOrder: "PO",
  invoice: "INV",
  supplierInvoice: "SINV",
  journal: "JE",
  posSession: "POS",
};

export async function documentNumber(
  tx: Prisma.TransactionClient,
  tenantId: string,
  kind: SequenceKind,
  year: number | string,
): Promise<string> {
  const sequence = await nextSequence(tx, tenantId, kind, year);
  return `${PREFIX[kind]}-${year}-${String(sequence).padStart(5, "0")}`;
}

async function highestExisting(
  tx: Prisma.TransactionClient,
  tenantId: string,
  kind: SequenceKind,
  year: number | string,
): Promise<number> {
  const prefix = `${PREFIX[kind]}-${year}-`;
  // الأرقام محشوة بـ padStart(5)، فالترتيب النصي التنازلي يعطي أعلى رقم مباشرة.
  // findFirst يستفيد من الفهرس الفريد ولا يحتاج قراءة كل المستندات أثناء حجز القفل.
  let last: string | undefined;
  if (kind === "quotation") {
    last = (await tx.quotation.findFirst({
      where: { tenantId, number: { startsWith: prefix } },
      orderBy: { number: "desc" },
      select: { number: true },
    }))?.number;
  } else if (kind === "salesOrder") {
    last = (await tx.salesOrder.findFirst({
      where: { tenantId, number: { startsWith: prefix } },
      orderBy: { number: "desc" },
      select: { number: true },
    }))?.number;
  } else if (kind === "purchaseOrder") {
    last = (await tx.purchaseOrder.findFirst({
      where: { tenantId, number: { startsWith: prefix } },
      orderBy: { number: "desc" },
      select: { number: true },
    }))?.number;
  } else if (kind === "invoice") {
    last = (await tx.invoice.findFirst({
      where: { tenantId, invoiceNumber: { startsWith: prefix } },
      orderBy: { invoiceNumber: "desc" },
      select: { invoiceNumber: true },
    }))?.invoiceNumber;
  } else if (kind === "supplierInvoice") {
    last = (await tx.supplierInvoice.findFirst({
      where: { tenantId, number: { startsWith: prefix } },
      orderBy: { number: "desc" },
      select: { number: true },
    }))?.number;
  } else if (kind === "posSession") {
    last = (await tx.posSession.findFirst({
      where: { tenantId, number: { startsWith: prefix } },
      orderBy: { number: "desc" },
      select: { number: true },
    }))?.number;
  } else {
    last = (await tx.journalEntry.findFirst({
      where: { tenantId, entryNumber: { startsWith: prefix } },
      orderBy: { entryNumber: "desc" },
      select: { entryNumber: true },
    }))?.entryNumber;
  }
  return last ? Number(last.slice(prefix.length)) || 0 : 0;
}

export async function nextSequence(
  tx: Prisma.TransactionClient,
  tenantId: string,
  kind: SequenceKind,
  year: number | string,
): Promise<number> {
  const key = `seq.${kind}.${year}`;
  // قفل المعاملة يمنع عمليتين من قراءة نفس القيمة قبل كتابة الجديدة
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${tenantId}:${key}`})::bigint)`;

  const row = await tx.setting.findUnique({
    where: { tenantId_key: { tenantId, key } },
    select: { value: true },
  });
  const stored = Number(row?.value ?? "0");
  // أول تشغيل بعد الترقية: نبدأ من أعلى رقم موجود حتى لا نتصادم مع بيانات سابقة
  const base = row
    ? (Number.isFinite(stored) && stored > 0 ? Math.floor(stored) : 0)
    : await highestExisting(tx, tenantId, kind, year);
  const next = base + 1;
  await tx.setting.upsert({
    where: { tenantId_key: { tenantId, key } },
    create: { tenantId, key, category: "sequence", value: String(next) },
    update: { value: String(next) },
  });
  return next;
}
