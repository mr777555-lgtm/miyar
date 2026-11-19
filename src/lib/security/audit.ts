import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";

export type SecurityEventInput = {
  type: string;
  severity?: string;
  ip?: string | null;
  path?: string | null;
  method?: string | null;
  userAgent?: string | null;
  detail?: string | null;
  source?: string;
};

export type RequestContext = {
  ip: string;
  path: string;
  method: string;
  userAgent: string;
};

/** سياق الطلب الحالي — يعمل داخل Route Handler أو Server Component */
export async function requestContext(): Promise<RequestContext> {
  try {
    const h = await headers();
    const first = (name: string) => (h.get(name) ?? "").split(",")[0]?.trim() ?? "";
    let ip = first("cf-connecting-ip") || first("x-forwarded-for") || first("x-real-ip");
    ip = ip.replace(/^::ffff:/, "");
    if (ip === "::1" || ip === "0:0:0:0:0:0:0:1") ip = "127.0.0.1";
    return {
      ip: ip || "unknown",
      path: h.get("x-invoke-path") || h.get("next-url") || "(server)",
      method: h.get("x-forwarded-method") || "(server)",
      userAgent: (h.get("user-agent") ?? "").slice(0, 300),
    };
  } catch {
    return { ip: "unknown", path: "(server)", method: "(server)", userAgent: "" };
  }
}

/** تسجيل حدث أمني — لا يفشل الطلب أبدًا إن تعذّر التسجيل */
export async function logSecurityEvent(input: SecurityEventInput): Promise<void> {
  try {
    await prisma.securityEvent.create({
      data: {
        type: input.type.slice(0, 64),
        severity: (input.severity ?? "info").slice(0, 24),
        ip: input.ip?.slice(0, 64) ?? null,
        path: input.path?.slice(0, 300) ?? null,
        method: input.method?.slice(0, 16) ?? null,
        userAgent: input.userAgent?.slice(0, 300) ?? null,
        detail: input.detail?.slice(0, 1000) ?? null,
        source: (input.source ?? "api").slice(0, 32),
      },
    });
  } catch {
    /* الأمان لا يعطّل العملية */
  }
}

/** تسجيل حدث مع سياق الطلب الحالي */
export async function logRequestEvent(
  input: Omit<SecurityEventInput, "ip" | "path" | "method" | "userAgent">,
): Promise<void> {
  const ctx = await requestContext();
  await logSecurityEvent({ ...ctx, ...input });
}
