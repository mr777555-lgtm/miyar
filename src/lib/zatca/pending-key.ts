import { prisma } from "@/lib/prisma";
import { openZatcaSecret, sealZatcaSecret } from "@/lib/zatca/secrets";

/**
 * المفتاح الخاص الناتج عن توليد CSR يُحفظ مشفّراً في قاعدة البيانات تحت مفتاح
 * مرتبط بالفرع، ولا يُعاد إلى المتصفح إطلاقاً. يقرأه onboarding لاحقاً ثم يحذفه.
 * التخزين في Setting يتجنّب هجرة Schema ويبقي السر خارج الاستجابات والسجلات.
 */
const pendingKey = (branchId: string) => `zatca.csr.pending:${branchId}`;

export async function storePendingPrivateKey(
  tenantId: string,
  branchId: string,
  privateKeyPem: string,
): Promise<void> {
  const sealed = sealZatcaSecret(privateKeyPem);
  await prisma.setting.upsert({
    where: { tenantId_key: { tenantId, key: pendingKey(branchId) } },
    create: { tenantId, key: pendingKey(branchId), category: "zatca", value: sealed },
    update: { value: sealed },
  });
}

/** يقرأ المفتاح المعلّق ويحذفه ذرياً حتى لا يُستعمل أكثر من مرة. */
export async function takePendingPrivateKey(
  tenantId: string,
  branchId: string,
): Promise<string | null> {
  const key = pendingKey(branchId);
  return prisma.$transaction(async (tx) => {
    const row = await tx.setting.findUnique({
      where: { tenantId_key: { tenantId, key } },
      select: { value: true },
    });
    if (!row) return null;
    await tx.setting.delete({ where: { tenantId_key: { tenantId, key } } });
    return openZatcaSecret(row.value);
  });
}
