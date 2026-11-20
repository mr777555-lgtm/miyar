import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { FIREWALL } from "@/lib/security/edge";
import { logSecurityEvent } from "@/lib/security/audit";

/** مستقبل داخلي لأحداث الـ Edge middleware (لا يمكنه الوصول إلى Prisma) */
const schema = z.object({
  type: z.string().min(1).max(64),
  severity: z.string().max(24).optional(),
  ip: z.string().max(64).optional(),
  path: z.string().max(300).optional(),
  method: z.string().max(16).optional(),
  userAgent: z.string().max(300).optional(),
  detail: z.string().max(1000).optional(),
});

export async function POST(request: Request) {
  try {
    const supplied = Buffer.from(request.headers.get("x-firewall-secret") ?? "");
    const expected = Buffer.from(FIREWALL.ingestSecret);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "حدث غير صالح" }, { status: 422 });
    await logSecurityEvent({ ...parsed.data, source: "middleware" });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "تعذّر تسجيل الحدث" }, { status: 400 });
  }
}
