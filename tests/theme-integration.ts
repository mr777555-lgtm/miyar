import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_UI_THEME, THEME_KEY, parseTheme, type UiTheme } from "../src/lib/theme";
import { getUiTheme, saveUiTheme } from "../src/lib/theme-store";

const prisma = new PrismaClient();
const where = (tenantId: string) => ({ tenantId_key: { tenantId, key: THEME_KEY } });

async function snapshot(tenantId: string) {
  return prisma.setting.findUnique({ where: where(tenantId), select: { value: true, category: true } });
}

async function restore(tenantId: string, row: Awaited<ReturnType<typeof snapshot>>) {
  if (!row) {
    await prisma.setting.deleteMany({ where: { tenantId, key: THEME_KEY } });
    return;
  }
  await prisma.setting.upsert({
    where: where(tenantId),
    create: { tenantId, key: THEME_KEY, category: row.category ?? "general", value: row.value },
    update: { category: row.category ?? "general", value: row.value },
  });
}

async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { vatNumber: "300000000000003" } });
  const other = await prisma.tenant.findFirst({ where: { id: { not: tenant.id } } });
  const original = await snapshot(tenant.id);
  const otherOriginal = other ? await snapshot(other.id) : null;

  try {
    const custom = parseTheme(JSON.stringify({
      ...DEFAULT_UI_THEME,
      accent: "#2563eb",
      success: "#16a34a",
      warning: "#d97706",
      danger: "#dc2626",
      link: "#4f46e5",
      surface: "#ffffff",
      line: "#d4d4d8",
      fontSize: 18,
      lineHeight: 1.7,
      radius: 10,
      density: "compact",
      navHidden: ["/pos"],
      appName: "شركة الاختبار",
    }));

    await saveUiTheme(tenant.id, custom);
    const loaded = await getUiTheme(tenant.id);
    assert.deepEqual(loaded, custom, "جولة الحفظ/القراءة يجب أن تحتفظ بكل الحقول الجديدة");

    const raw = await snapshot(tenant.id);
    assert.ok(raw?.value);
    const stored = JSON.parse(raw!.value!) as Record<string, unknown>;
    assert.equal(stored.fontSize, 18);
    assert.equal(stored.density, "compact");
    assert.deepEqual(stored.navHidden, ["/pos"]);

    if (other) {
      const untouched = await getUiTheme(other.id);
      assert.notDeepEqual(untouched, custom, "هوية الشركة الأخرى لا تتأثر");
      assert.deepEqual(await snapshot(other.id), otherOriginal);
    }

    // حتى لو تجاوز مسار جديد تحقق API، يبقى التخزين آمنًا.
    const hostile = {
      ...custom,
      accent: "javascript:alert(1)",
      logoUrl: "//evil.example/logo.png",
      fontSize: 999,
      navHidden: ["/settings", "/unknown"],
    } as unknown as UiTheme;
    await saveUiTheme(tenant.id, hostile);
    const cleaned = await getUiTheme(tenant.id);
    assert.equal(cleaned.accent, DEFAULT_UI_THEME.accent);
    assert.equal(cleaned.logoUrl, "");
    assert.equal(cleaned.fontSize, 20);
    assert.deepEqual(cleaned.navHidden, []);

    console.log("✅ Theme integration: حفظ كامل لكل شركة، عزل المستأجرين، وتنظيف القيم الخطرة");
  } finally {
    await restore(tenant.id, original);
    if (other) await restore(other.id, otherOriginal);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
