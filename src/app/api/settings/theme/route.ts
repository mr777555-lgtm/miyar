import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { NAV_HREFS, PROTECTED_NAV_HREFS } from "@/lib/navigation";
import { requireAuth } from "@/lib/rbac";
import { DEFAULT_UI_THEME } from "@/lib/theme";
import { getUiTheme, saveUiTheme } from "@/lib/theme-store";
import { logRequestEvent } from "@/lib/security/audit";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "اللون يجب أن يكون بصيغة #RRGGBB");
const logoUrl = z
  .string()
  .trim()
  .max(300)
  .refine((value) => value === "" || (value.startsWith("/") && !value.startsWith("//")), {
    message: "مسار الشعار يجب أن يكون محلياً داخل التطبيق",
  });
const navHref = z.string().refine(
  (value) => NAV_HREFS.includes(value) && !PROTECTED_NAV_HREFS.includes(value),
  { message: "عنصر القائمة غير معروف أو محمي" },
);

/** الحقول الجديدة لها قيم افتراضية حتى تبقى طلبات العملاء القديمة مقبولة. */
const schema = z.object({
  accent: hex,
  ink: hex,
  paper: hex,
  success: hex.default(DEFAULT_UI_THEME.success),
  warning: hex.default(DEFAULT_UI_THEME.warning),
  danger: hex.default(DEFAULT_UI_THEME.danger),
  link: hex.default(DEFAULT_UI_THEME.link),
  surface: hex.default(DEFAULT_UI_THEME.surface),
  line: hex.default(DEFAULT_UI_THEME.line),
  fontSize: z.number().int().min(13).max(20).default(DEFAULT_UI_THEME.fontSize),
  lineHeight: z.number().min(1.2).max(2).default(DEFAULT_UI_THEME.lineHeight),
  radius: z.number().int().min(0).max(16).default(DEFAULT_UI_THEME.radius),
  density: z.enum(["compact", "comfortable", "spacious"]).default(DEFAULT_UI_THEME.density),
  navHidden: z.array(navHref).max(NAV_HREFS.length).default([]),
  appName: z.string().trim().min(1).max(60),
  tagline: z.string().trim().max(120),
  logoText: z.string().trim().min(1).max(3),
  logoUrl,
});

export async function GET() {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    return NextResponse.json(await getUiTheme(user.activeTenantId ?? user.tenantId));
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "settings.manage" });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات الهوية غير صالحة" }, { status: 422 });
    }
    const theme = parsed.data;
    const tenantId = user.activeTenantId ?? user.tenantId;
    await saveUiTheme(tenantId, theme);
    await logRequestEvent({
      tenantId,
      type: "SETTINGS_UPDATE",
      severity: "info",
      detail: "تم تحديث هوية واجهة مِعْيار",
      source: "api",
    });
    return NextResponse.json({ ok: true, theme });
  } catch (error) {
    return apiError(error);
  }
}
