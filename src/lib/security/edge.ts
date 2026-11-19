/* ============================================================
   نواة جدار الحماية — تعمل في Edge runtime
   لا تستورد Prisma ولا أي واجهة خاصة بـ Node.
   ============================================================ */

export type HeaderBag = { get(name: string): string | null };

/* إعدادات تُقرأ من env (مرجوعة صراحةً حتى تُضمَّن في حزمة Edge) */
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
  ingestSecret: process.env.FIREWALL_INGEST_SECRET ?? "miyar-local-ingest",
};

export function parseIpList(value?: string | null): string[] {
  return (value ?? "")
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** استخراج عنوان العميل مع دعم reverse-proxy وإزالة IPv4-mapped IPv6 */
export function clientIp(headers: HeaderBag): string {
  const first = (name: string) => (headers.get(name) ?? "").split(",")[0]?.trim() ?? "";
  let ip = first("cf-connecting-ip") || first("x-forwarded-for") || first("x-real-ip");
  ip = ip.replace(/^::ffff:/, "");
  if (ip === "::1" || ip === "0:0:0:0:0:0:0:1") return "127.0.0.1";
  return ip || "unknown";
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
export function applySecurityHeaders(headers: Headers, secureRequest: boolean): void {
  headers.delete("x-powered-by");
  headers.set("x-frame-options", "DENY");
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
      // أداة المقاسات تعمل محلياً على المنفذ 8501 وتُعرض داخل iframe
      "frame-src 'self' http://localhost:8501 http://127.0.0.1:8501",
      "frame-ancestors 'none'",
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
  if (!origin) return false; // عملاء غير متصفح (CLI) — تعتمد على المصادقة
  try {
    const originHost = new URL(origin).host;
    const host = request.headers.get("host") || new URL(request.url).host;
    return originHost !== host;
  } catch {
    return true;
  }
}
