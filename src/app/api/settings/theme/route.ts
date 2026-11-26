import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requireAuth } from "@/lib/rbac";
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

const schema = z.object({
  accent: hex,
  ink: hex,
  paper: hex,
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
