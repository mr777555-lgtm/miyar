import { NextResponse } from "next/server";
import { getPumpHealth } from "@/lib/pump-runs";

export const dynamic = "force-dynamic";

/**
 * فحص جاهزية أداة التصميم المدمجة من داخل مِعْيار.
 * يقرأ نقطة صحة Streamlit من الخادم نفسه، ويسمح للواجهة بإظهار رسالة واضحة
 * بدل إطار فارغ عندما تكون الخدمة متوقفة.
 */
export async function GET() {
  const ok = await getPumpHealth();
  return NextResponse.json(
    { ok },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
