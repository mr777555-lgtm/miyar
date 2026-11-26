import { getToken } from "next-auth/jwt";
import { NextFetchEvent, NextRequest, NextResponse } from "next/server";
import {
  FIREWALL,
  applySecurityHeaders,
  clientIp,
  csrfViolation,
  ipAllowed,
  parseIpList,
  rateLimit,
} from "@/lib/security/edge";

/* صفحات تتطلب جلسة (نفس سلوك next-auth/middleware السابق + مركز الأمان) */
const PROTECTED = [/^\/(dashboard|pos|products|inventory|customers|invoices|accounting|reports|settings|security|pump-sizing|compliance|quotations|sales-orders)(\/|$)/,
  // الأداة المدمجة محمية بنفس جلسة مِعْيار — لا تُكشف عبر المنفذ 3000 دون تسجيل دخول
  /^\/(pump|static|_stcore)(\/|$)/];
const INGEST_PATH = "/api/security/ingest";

type FirewallEvent = {
  type: string;
  severity: string;
  ip: string;
  path: string;
  method: string;
  userAgent: string;
  detail?: string;
};

function isSecure(request: NextRequest): boolean {
  return (
    request.nextUrl.protocol === "https:" ||
    (request.headers.get("x-forwarded-proto") ?? "").split(",")[0]?.trim() === "https"
  );
}

/** إرسال الحدث إلى طبقة Node لتسجيله في قاعدة البيانات — لا يعطّل الاستجابة */
function report(event: NextFetchEvent, request: NextRequest, payload: FirewallEvent) {
  try {
    event.waitUntil(
      fetch(new URL(INGEST_PATH, request.url), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-firewall-secret": FIREWALL.ingestSecret,
        },
        body: JSON.stringify(payload),
      }).catch(() => undefined),
    );
  } catch {
    /* التسجيل أمنيًا لا يجب أن يكسر الطلب */
  }
}

function blocked(request: NextRequest, status: number, message: string, retryAfter?: number) {
  const headers = retryAfter ? { "retry-after": String(retryAfter) } : undefined;
  const res = request.nextUrl.pathname.startsWith("/api/")
    ? NextResponse.json({ error: message }, { status, headers })
    : new NextResponse(message, {
        status,
        headers: { "content-type": "text/plain; charset=utf-8", ...headers },
      });
  if (FIREWALL.headers) {
    applySecurityHeaders(res.headers, isSecure(request), request.nextUrl.pathname.startsWith("/pump/"));
  }
  return res;
}

async function guardPage(request: NextRequest) {
  if (!PROTECTED.some((re) => re.test(request.nextUrl.pathname))) return NextResponse.next();
  try {
    const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
    if (token) return NextResponse.next();
  } catch {
    /* أي خطأ في قراءة الرمز يُعامل كغياب جلسة */
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("callbackUrl", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(url);
}

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const path = request.nextUrl.pathname;
  const isIngest = path === INGEST_PATH;
  const isPaymentWebhook = path === "/api/payments/webhook";
  const isLoginPost = (path === "/api/auth/callback/credentials" || path === "/login") && request.method === "POST";
  const ip = clientIp(request.headers);
  const ua = (request.headers.get("user-agent") ?? "").slice(0, 300);
  const extra: Record<string, string> = {};

  if (FIREWALL.enabled) {
    // نقطة التسجيل الداخلية مستثناة من CSRF/IP لكنها تخضع لحدّها الخاص
    if (isIngest) {
      const decision = rateLimit(`ingest:${ip}`, FIREWALL.ingestLimit, 60_000);
      if (!decision.allowed) {
        return blocked(request, 429, "طلبات كثيرة جدًا", decision.retryAfter);
      }
    }

    // 1) قواعد العنوان
    if (!isIngest && !ipAllowed(ip, parseIpList(FIREWALL.allowIps), parseIpList(FIREWALL.denyIps))) {
      report(event, request, {
        type: "IP_BLOCKED", severity: "critical", ip, path, method: request.method, userAgent: ua,
        detail: "عنوان غير مسموح به حسب سياسة جدار الحماية",
      });
      return blocked(request, 403, "الوصول محظور من هذا العنوان");
    }

    // 2) حماية CSRF عبر مطابقة Origin
    // Webhook موثّق بتوقيع HMAC؛ origin المزوّد ليس origin التطبيق
    if (!isIngest && !isPaymentWebhook && FIREWALL.csrf && csrfViolation(request)) {
      report(event, request, {
        type: "CSRF_BLOCK", severity: "critical", ip, path, method: request.method, userAgent: ua,
        detail: request.headers.get("origin") ?? "origin مفقود/غير مطابق",
      });
      return blocked(request, 403, "طلب غير مسموح — فشل تحقق المصدر");
    }

    // 3) تحديد المعدل
    if (!isIngest && request.method !== "OPTIONS") {
      const login = isLoginPost;
      const limit = login ? FIREWALL.loginLimit : FIREWALL.apiLimit;
      const windowMs = login ? FIREWALL.loginWindowMs : FIREWALL.apiWindowMs;
      if (path.startsWith("/api/") || login || path === "/login") {
        const decision = rateLimit(`${login ? "login" : "api"}:${ip}`, limit, windowMs);
        extra["x-ratelimit-remaining"] = String(decision.remaining);
        if (!decision.allowed) {
          report(event, request, {
            type: "RATE_LIMIT", severity: "warning", ip, path, method: request.method, userAgent: ua,
            detail: `تجاوز الحد: ${limit} طلب / ${Math.round(windowMs / 1000)} ثانية`,
          });
          return blocked(request, 429, "طلبات كثيرة جدًا — حاول لاحقًا", decision.retryAfter);
        }
      }
    }
  }

  const response = await guardPage(request);
  for (const [key, value] of Object.entries(extra)) response.headers.set(key, value);
  if (FIREWALL.headers) {
    applySecurityHeaders(response.headers, isSecure(request), path.startsWith("/pump/"));
  }
  response.headers.set("x-firewall", "miyar/1.0");
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf)$).*)",
  ],
};
