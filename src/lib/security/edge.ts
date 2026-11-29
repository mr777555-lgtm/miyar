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
const TRUST_PROXY_HOPS = Math.max(0, Math.floor(Number(process.env.TRUST_PROXY_HOPS ?? "0") || 0));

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
 * استخراج عنوان العميل من X-Forwarded-For فقط عند وجود بروكسيات موثوقة معلومة.
 * لا تُقرأ cf-connecting-ip / x-real-ip من عميل عشوائي لأنها قابلة للتزوير.
 *
 * قواعد صارمة:
 * - TRUST_PROXY_HOPS=0 (الافتراضي): تجاهل XFF تماماً وإرجاع "unknown"؛ هذا هو النشر المباشر المحلي.
 * - عند ضبطه بـ N، يجب أن تحتوي السلسلة على N+1 قيمة على الأقل، ويُؤخذ العميل من
 *   اليمين بعلامة N (آخر قيمة هي عنوان البروكسي الذي ألصقها). أي قيمة واحدة مع N>=1
 *   تعني أن عميلاً مباشراً زوّر الترويسة → فشل مغلق بدل تصديقها.
 * - يجب ألا يُضبط هذا المتغير إلا خلف بروكسي يعيد كتابة XFF ولا يمرّر قيمة العميل.
 */
export function clientIp(headers: HeaderBag): string {
  if (TRUST_PROXY_HOPS <= 0) return "unknown";
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (chain.length < TRUST_PROXY_HOPS + 1) return "unknown";
  const ip = chain[chain.length - TRUST_PROXY_HOPS - 1] ?? "";
  // رفض القيم غير العنوانية قبل استخدامها في قواعد الحظر/التحديد.
  if (!/^[0-9a-fA-F:.]+$/.test(ip) || ip.length > 45) return "unknown";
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

/** تحويل IPv6 (مضغوط أو مع IPv4 مدمج) إلى عدد 128-بت */
function ipv6ToBigInt(input: string): bigint | null {
  let ip = input.trim().toLowerCase();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);

  // ::ffff:192.168.1.1 أو ::192.168.1.1
  const lastColon = ip.lastIndexOf(":");
  if (lastColon >= 0 && ip.slice(lastColon + 1).includes(".")) {
    const v4 = ipv4ToInt(ip.slice(lastColon + 1));
    if (v4 === null) return null;
    ip =
      ip.slice(0, lastColon + 1) +
      ((v4 >>> 16) & 0xffff).toString(16) + ":" +
      (v4 & 0xffff).toString(16);
  }

  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length > 7) return null;

  const words = halves.length === 2
    ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
    : left;
  if (words.length !== 8) return null;

  let value = 0n;
  for (const word of words) {
    if (!/^[0-9a-f]{1,4}$/.test(word)) return null;
    value = (value << 16n) | BigInt(parseInt(word, 16));
  }
  return value;
}

function mask128(bits: number): bigint {
  if (bits <= 0) return 0n;
  if (bits >= 128) return (1n << 128n) - 1n;
  return ((1n << BigInt(bits)) - 1n) << BigInt(128 - bits);
}

function stripIpv4Mapped(value: string): string {
  return value.trim().replace(/^::ffff:/i, "");
}

/** يطابق IP أو CIDR حقيقيًا (IPv4 و IPv6) */
export function ipMatches(rule: string, ip: string): boolean {
  const r = stripIpv4Mapped(rule);
  const candidate = stripIpv4Mapped(ip);
  if (!r || r === "*" || r.toLowerCase() === "all") return true;

  if (r.includes("/")) {
    const [base, bitsRaw] = r.split("/");
    const bits = Number(bitsRaw);
    if (base.includes(":")) {
      if (!Number.isInteger(bits) || bits < 0 || bits > 128) return false;
      const a = ipv6ToBigInt(base);
      const b = ipv6ToBigInt(candidate);
      if (a === null || b === null) return false;
      const mask = mask128(bits);
      return (a & mask) === (b & mask);
    }
    const a = ipv4ToInt(base);
    const b = ipv4ToInt(candidate);
    if (a !== null && b !== null && Number.isInteger(bits) && bits >= 0 && bits <= 32) {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (a & mask) === (b & mask);
    }
    return false;
  }

  if (r.includes(":")) {
    const a = ipv6ToBigInt(r);
    const b = ipv6ToBigInt(candidate);
    return a !== null && b !== null && a === b;
  }
  return candidate === r;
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
      "worker-src 'self'",
      "manifest-src 'self'",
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
