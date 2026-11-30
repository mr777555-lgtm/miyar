import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const ROLLBACK = "ROLLBACK_ZATCA_CREDENTIALS_TEST";

async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { vatNumber: "300000000000003" } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { tenantId: tenant.id, code: "MAIN" } });
  const stamp = Date.now().toString(36);
  // بيئة اختبار منفصلة حتى لا نلمس شهادة الفرع الحقيقية.
  const environment = `sandbox-test-${stamp}`;

  let rolledBack = false;
  try {
    await prisma.$transaction(async (tx) => {
      const creator = await tx.user.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: `مُدخل الاعتماد ${stamp}`,
          email: `zatca-creator-${stamp}@example.test`,
          passwordHash: "test-only",
          role: "ADMIN",
        },
      });
      const other = await tx.user.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: `مُحدِّث الاعتماد ${stamp}`,
          email: `zatca-updater-${stamp}@example.test`,
          passwordHash: "test-only",
          role: "ADMIN",
        },
      });

      const certificate = await tx.zATCACertificate.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          environment,
          csid: `csid-${stamp}`,
          secret: "sealed-test",
          isActive: false,
          createdById: creator.id,
        },
      });
      const saved = await tx.zATCACertificate.findUniqueOrThrow({
        where: { id: certificate.id },
        include: { createdBy: true },
      });
      assert.equal(saved.createdById, creator.id);
      assert.equal(saved.createdBy?.name, creator.name);

      // تحديث الشهادة من موظف آخر (تدوير البيانات) لا يغيّر من أدخلها أول مرة.
      await tx.zATCACertificate.upsert({
        where: {
          tenantId_branchId_environment: { tenantId: tenant.id, branchId: branch.id, environment },
        },
        update: { secret: "sealed-rotated", isActive: false },
        create: {
          tenantId: tenant.id,
          branchId: branch.id,
          environment,
          secret: "sealed-rotated",
          isActive: false,
          createdById: other.id,
        },
      });
      const rotated = await tx.zATCACertificate.findUniqueOrThrow({ where: { id: certificate.id } });
      assert.equal(rotated.createdById, creator.id, "تدوير الاعتماد لا يجب أن يبدّل المُدخل");

      // حذف المستخدم لا يحذف سجل الاعتماد؛ يبقى أثر المُدخل بلا رابط.
      await tx.user.delete({ where: { id: creator.id } });
      const afterDelete = await tx.zATCACertificate.findUniqueOrThrow({ where: { id: certificate.id } });
      assert.equal(afterDelete.createdById, null);

      throw new Error(ROLLBACK);
    });
  } catch (error) {
    if (!(error instanceof Error) || error.message !== ROLLBACK) throw error;
    rolledBack = true;
  }
  assert.equal(rolledBack, true, "يجب التراجع عن بيانات الاختبار");
  console.log("✅ تتبع مُدخل بيانات اعتماد ZATCA: الحفظ، التدوير، وحذف المستخدم");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
