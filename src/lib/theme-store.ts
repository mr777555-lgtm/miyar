import { prisma } from "@/lib/prisma";
import { DEFAULT_UI_THEME, parseTheme, THEME_KEY, type UiTheme } from "@/lib/theme";

export async function getUiTheme(tenantId: string | null | undefined): Promise<UiTheme> {
  if (!tenantId) return { ...DEFAULT_UI_THEME };
  const row = await prisma.setting.findUnique({
    where: { tenantId_key: { tenantId, key: THEME_KEY } },
    select: { value: true },
  });
  return parseTheme(row?.value);
}

export async function saveUiTheme(tenantId: string, theme: UiTheme): Promise<void> {
  // تنظيف أخير قبل الخزن حتى لو تجاوز أي مسار جديد التحقق الموجود في API.
  const value = JSON.stringify(parseTheme(JSON.stringify(theme)));
  await prisma.setting.upsert({
    where: { tenantId_key: { tenantId, key: THEME_KEY } },
    create: { tenantId, key: THEME_KEY, category: "general", value },
    update: { value },
  });
}
