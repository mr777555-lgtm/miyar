import type { Prisma } from "@prisma/client";

/**
 * عدّاد أرقام المستندات لكل شركة/سنة.
 *
 * المشكلة التي يعالجها: العدّاد كان يُحسب بـ `count + 1` داخل معاملة، وهو غير ذري
 * تحت الطلبات المتزامنة، كما أن رقم الفاتورة/القيد كان مشتقاً من ICV الخاص بالفرع
 * فيتكرر بين فروع الشركة الواحدة. هنا نستخدم قفل استشارة داخل المعاملة
 * (pg_advisory_xact_lock) ثم نزيد قيمة مخزّنة في Setting ذرياً.
 */
export type SequenceKind = "quotation" | "salesOrder" | "invoice" | "journal" | "posSession";

const PREFIX: Record<SequenceKind, string> = {
  quotation: "QUO",
  salesOrder: "SO",
  invoice: "INV",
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
  let numbers: string[] = [];
  if (kind === "quotation") {
    numbers = (await tx.quotation.findMany({
      where: { tenantId, number: { startsWith: prefix } },
      select: { number: true },
    })).map((row) => row.number);
  } else if (kind === "salesOrder") {
    numbers = (await tx.salesOrder.findMany({
      where: { tenantId, number: { startsWith: prefix } },
      select: { number: true },
    })).map((row) => row.number);
  } else if (kind === "invoice") {
    numbers = (await tx.invoice.findMany({
      where: { tenantId, invoiceNumber: { startsWith: prefix } },
      select: { invoiceNumber: true },
    })).map((row) => row.invoiceNumber);
  } else if (kind === "posSession") {
    numbers = (await tx.posSession.findMany({
      where: { tenantId, number: { startsWith: prefix } },
      select: { number: true },
    })).map((row) => row.number);
  } else {
    numbers = (await tx.journalEntry.findMany({
      where: { tenantId, entryNumber: { startsWith: prefix } },
      select: { entryNumber: true },
    })).map((row) => row.entryNumber);
  }
  return numbers.reduce((max, value) => {
    const parsed = Number(value.slice(prefix.length));
    return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
  }, 0);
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
