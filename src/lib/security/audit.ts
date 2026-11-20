import type { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { clientIp } from "./edge";

export type SecurityEventInput = {
  type: string;
  severity?: string;
  ip?: string | null;
  path?: string | null;
  method?: string | null;
  userAgent?: string | null;
  detail?: string | null;
  source?: string;
  tenantId?: string | null;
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
    return {
      ip: clientIp(h),
      path: h.get("x-invoke-path") || h.get("next-url") || "(server)",
      method: h.get("x-forwarded-method") || "(server)",
      userAgent: (h.get("user-agent") ?? "").slice(0, 300),
    };
  } catch {
    return { ip: "unknown", path: "(server)", method: "(server)", userAgent: "" };
  }
}

/** تحويل حدث إلى بيانات Prisma بحدود آمنة (لا يمرّر أي نص خام غير مقيّد) */
function eventData(input: SecurityEventInput) {
  return {
    type: input.type.slice(0, 64),
    severity: (input.severity ?? "info").slice(0, 24),
    ip: input.ip?.slice(0, 64) ?? null,
    path: input.path?.slice(0, 300) ?? null,
    method: input.method?.slice(0, 16) ?? null,
    userAgent: input.userAgent?.slice(0, 300) ?? null,
    detail: input.detail?.slice(0, 1000) ?? null,
    source: (input.source ?? "api").slice(0, 32),
    tenantId: input.tenantId ?? null,
  };
}

/**
 * تسجيل حدث داخل معاملة موجودة.
 * الأحداث الحرجة تُكتب داخل نفس المعاملة حتى يفشل إصدار الفاتورة/الإرسال
 * إذا تعذّر تسجيل أثره (fail-closed).
 */
export async function logTxEvent(
  tx: Prisma.TransactionClient,
  input: SecurityEventInput,
): Promise<void> {
  await tx.securityEvent.create({ data: eventData(input) });
}

/**
 * تسجيل حدث أمني. افتراضيًا لا يعطّل الطلب؛ عند required=true يُفشل تسجيل
 * الأحداث الحرجة العملية بدل إخفاء الفشل.
 */
export async function logSecurityEvent(
  input: SecurityEventInput,
  options?: { required?: boolean },
): Promise<void> {
  try {
    await prisma.securityEvent.create({ data: eventData(input) });
  } catch (error) {
    if (options?.required) {
      console.error("required_audit_write_failed", error);
      throw new Error("AUDIT_LOG_FAILED");
    }
    /* الأحداث غير الحرجة لا تعطّل العملية */
  }
}

/** تسجيل حدث مع سياق الطلب الحالي */
export async function logRequestEvent(
  input: Omit<SecurityEventInput, "ip" | "path" | "method" | "userAgent">,
  options?: { required?: boolean },
): Promise<void> {
  const ctx = await requestContext();
  await logSecurityEvent({ ...ctx, ...input }, options);
}
