/* ============================================================
   نواة جدار الحماية — تعمل في Edge runtime
   لا تستورد Prisma ولا أي واجهة خاصة بـ Node.
   ============================================================ */

export type HeaderBag = { get(name: string): string | null };

/* إعدادات تُقرأ من env (مرجوعة صراحةً حتى تُضمَّن في حزمة Edge) */
/** لا يوجد سر افتراضي — غيابه يعني فشلًا مغلقًا بدل قبول أحداث مزوّرة */
const ingestSecret = process.env.FIREWALL_INGEST_SECRET;
if (!ingestSecret) throw new Error("FIREWALL_INGEST_SECRET is required");

/** عدد بروكسيات reversed موثوقة تضيف عنوان العميل إلى X-Forwarded-For */
const TRUST_PROXY_HOPS = Number(process.env.TRUST_PROXY_HOPS ?? "0");

export const FIREWALL = {
  enabled: (process.env.FIREWALL_ENABLED ?? "true") !== "false",
  csrf: (process.env.FIREWALL_CSRF ?? "true") !== "false",
  headers: (process.env.FIREWALL_HEADERS ?? "true") !== "false",
  allowIps: process.env.FIREWALL_ALLOW_IPS ?? "",
  denyIps: process.env.FIREWALL_DENY_IPS ?? "",
  loginLimit: Number(process.env.FIREWALL_LOGIN_LIMIT ?? 8),
  loginWindowMs: Number(process.env.FIREWALL_LOGIN_WINDOW_MS ?? 900_000),
  apiLimit: Number(process.env.FIREWALL_API_LIMIT ?? 120),
  apiWindowMs: Number(process.env.FIREWALL_API_WINDOW_MS ?? 60_000),
  ingestLimit: Number(process.env.FIREWALL_INGEST_LIMIT ?? 120),
  ingestSecret,
};

export function parseIpList(value?: string | null): string[] {
  return (value ?? "")
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * استخراج عنوان العميل من X-Forwarded-For فقط، وبعدد قفزات موثوقة معلوم.
 * لا تُقرأ cf-connecting-ip / x-real-ip من عميل عشوائي لأنها قابلة للتزوير.
 * عند TRUST_PROXY_HOPS=0 نفشل مغلقًا بـ "unknown" (اتصال مباشر بلا وكيل موثوق).
 */
export function clientIp(headers: HeaderBag): string {
  if (TRUST_PROXY_HOPS <= 0) return "unknown";
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const index = chain.length - TRUST_PROXY_HOPS;
  const ip = index >= 0 ? chain[index] : "";
  const normalized = ip.replace(/^::ffff:/, "");
  if (normalized === "::1" || normalized === "0:0:0:0:0:0:0:1") return "127.0.0.1";
  return normalized || "unknown";
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0);
}

/** يطابق IP أو CIDR (IPv4 كامل، IPv6 كبادئة best-effort) */
export function ipMatches(rule: string, ip: string): boolean {
  const r = rule.trim();
  if (!r || r === "*" || r.toLowerCase() === "all") return true;

  if (r.includes("/")) {
    const [base, bitsRaw] = r.split("/");
    const bits = Number(bitsRaw);
    const a = ipv4ToInt(base);
    const b = ipv4ToInt(ip);
    if (a !== null && b !== null && Number.isInteger(bits) && bits >= 0 && bits <= 32) {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (a & mask) === (b & mask);
    }
    return ip.toLowerCase().startsWith(base.toLowerCase());
  }

  if (r.includes(":")) {
    return ip.toLowerCase() === r.toLowerCase() || ip.toLowerCase().startsWith(r.toLowerCase());
  }
  return ip === r;
}

export function ipAllowed(
  ip: string,
  allowList: string[],
  denyList: string[],
  dynamicBlocks: string[] = [],
): boolean {
  if ([...denyList, ...dynamicBlocks].some((r) => ipMatches(r, ip))) return false;
  if (allowList.length > 0 && !allowList.some((r) => ipMatches(r, ip))) return false;
  return true;
}

/* ===== تحديد المعدل (fixed window، ذاكرة محلية لكل عامل Edge) ===== */
const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  }
  let bucket = buckets.get(key);
  if (!bucket || now >= bucket.reset) {
    bucket = { count: 0, reset: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  return {
    allowed: bucket.count <= limit,
    remaining: Math.max(0, limit - bucket.count),
    retryAfter: Math.max(1, Math.ceil((bucket.reset - now) / 1000)),
  };
}

/* ===== رؤوس أمنية ===== */
export function applySecurityHeaders(
  headers: Headers,
  secureRequest: boolean,
  allowFraming = false,
): void {
  headers.delete("x-powered-by");
  headers.set("x-frame-options", allowFraming ? "SAMEORIGIN" : "DENY");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("x-xss-protection", "1; mode=block");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
  headers.set("cross-origin-opener-policy", "same-origin");
  headers.set("cross-origin-resource-policy", "same-origin");
  headers.set(
    "content-security-policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self'",
      // أداة المقاسات تُعرض من نفس الأصل عبر /pump/ (بروكسي محلي)
      "frame-src 'self'",
      allowFraming ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  );
  if (secureRequest) {
    headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  }
  headers.set("x-firewall", "miyar/1.0");
}

/** فحص Origin لطلبات التعديل — حماية CSRF بدون تعديل كل نموذج */
export function csrfViolation(request: {
  method: string;
  headers: HeaderBag;
  url: string;
}): boolean {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method.toUpperCase())) return false;
  const origin = request.headers.get("origin");
  // غياب Origin في طلب يغيّر حالة الخادم يُعامل كخطر (fail-closed).
  if (!origin) return true;
  try {
    const host = request.headers.get("host") || new URL(request.url).host;
    const proto =
      request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      new URL(request.url).protocol.replace(":", "");
    const expected = `${proto}://${host}`;
    const received = new URL(origin);
    return `${received.protocol.replace(":", "")}://${received.host}` !== expected;
  } catch {
    return true;
  }
}
