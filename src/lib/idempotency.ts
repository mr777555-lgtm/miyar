import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";

/**
 * تنفيذ عملية إنشاء مرة واحدة لكل مفتاح داخل الشركة.
 *
 * القفل الاستشاري داخل المعاملة يمنع الطلبين المتزامنين من المرور على فحص
 * «السجل موجود؟» في نفس اللحظة؛ بدون القفل كان الثاني سيصطدم بقيد التفرد
 * (P2002) ويعود بخطأ داخلي بدل إعادة نتيجة الطلب الأول.
 *
 * إذا فشلت العملية تُلغى المعاملة بالكامل، فيُمكن إعادة المحاولة بأمان.
 */
/**
 * المفتاح مُقيَّد باسم العملية: نفس القيمة المرسلة إلى فاتورة وسند مختلفَين
 * لا يجب أن تُعيد نتيجة العملية الأولى عبر مسار آخر.
 */
export function scopedIdempotencyKey(operation: string, key: string): string {
  const scoped = `${operation}:${key}`;
  // عمود التخزين VarChar(120)؛ البادئة قد تزيد الطول، فنجزّئ عند اللزوم مع بقاء فصل العمليات.
  return scoped.length <= 120 ? scoped : createHash("sha256").update(scoped).digest("hex");
}

export async function withIdempotency<T extends object>(
  tx: Prisma.TransactionClient,
  tenantId: string,
  key: string | undefined,
  operation: string,
  work: () => Promise<T>,
): Promise<{ value: T; replayed: boolean }> {
  if (!key) return { value: await work(), replayed: false };
  const scopedKey = scopedIdempotencyKey(operation, key);

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`idem:${tenantId}:${scopedKey}`})::bigint)`;
  const existing = await tx.idempotencyKey.findUnique({
    where: { tenantId_key: { tenantId, key: scopedKey } },
    select: { result: true },
  });
  if (existing) return { value: existing.result as unknown as T, replayed: true };

  await tx.idempotencyKey.create({ data: { tenantId, key: scopedKey, result: {} } });
  const value = await work();
  await tx.idempotencyKey.update({
    where: { tenantId_key: { tenantId, key: scopedKey } },
    data: { result: value as unknown as Prisma.InputJsonValue },
  });
  return { value, replayed: false };
}

/** المفتاح اختياري، لكن إن وُجد يجب أن يكون بطول آمن ومحدد. */
export function readIdempotencyKey(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const key = String(value).trim();
  if (key.length < 8 || key.length > 120) throw new Error("INVALID_IDEMPOTENCY_KEY");
  return key;
}
