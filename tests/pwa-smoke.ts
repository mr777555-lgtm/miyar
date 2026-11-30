import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

async function main() {
  process.env.FIREWALL_INGEST_SECRET = "test-only-secret";
  const root = resolve(__dirname, "..");
  const read = (p: string) => readFileSync(resolve(root, p), "utf8");
  const pngSize = (p: string) => {
    const buf = readFileSync(resolve(root, p));
    if (buf.toString("ascii", 1, 4) !== "PNG") throw new Error(`NOT_PNG:${p}`);
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  };

  const sw = read("public/sw.js");
  const manifest = JSON.parse(read("public/manifest.webmanifest"));
  const offline = read("public/offline.html");
  const layout = read("src/app/layout.tsx");
  const provider = read("src/components/layout/PwaProvider.tsx");
  const queue = read("src/lib/pos/offline-queue.ts");

  // العامل الخدمي: لا يخزّن API ولا صفحات الجلسة، ويعرض فقط قشرة ثابتة.
  assert.match(sw, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(sw, /url\.pathname\.startsWith\("\/_next\/data\/"\)/);
  assert.match(sw, /CACHE = "miyar-shell-v3"/);
  assert.match(sw, /\/offline\.html/);
  assert.match(sw, /\/icons\/favicon\.ico/);
  assert.match(sw, /\/icons\/icon-maskable-512\.png/);
  assert.doesNotMatch(sw, /caches\.match\(request\)\s*\|\|\s*fetch\(request\)/);

  // المانيفست: RTL وبداية من الجذر (يُعاد توجيهه حسب الجلسة) ونطاق نفس الأصل.
  assert.equal(manifest.dir, "rtl");
  assert.equal(manifest.lang, "ar");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((i: { purpose: string }) => i.purpose === "maskable"));

  // أيقونات مولّدة محلياً بأسماء ثابتة وأحجام مطابقة للمانيفست.
  for (const name of ["favicon.ico", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) {
    assert.ok(existsSync(resolve(root, "public/icons", name)), `ICON_MISSING:${name}`);
  }
  assert.deepEqual(pngSize("public/icons/icon-192.png"), { width: 192, height: 192 });
  assert.deepEqual(pngSize("public/icons/icon-512.png"), { width: 512, height: 512 });
  assert.deepEqual(pngSize("public/icons/icon-maskable-512.png"), { width: 512, height: 512 });

  // صفحة عدم الاتصال توضّح أن الطابور محلي ولا تُفتح صفحات حساسة.
  assert.match(offline, /لا يوجد اتصال حالياً/);
  assert.match(offline, /تُحفظ محلياً/);

  // الربط في التخطيط العام مع بيانات التثبيت.
  assert.match(layout, /<PwaProvider \/>/);
  assert.match(layout, /manifest: "\/manifest\.webmanifest"/);
  assert.match(layout, /shortcut: "\/icons\/favicon\.ico"/);
  assert.match(layout, /icons\/icon-512\.png/);
  assert.match(layout, /lang="ar" dir="rtl"/);

  // التسجيل في سياق آمن وبجلسة مصادَقة فقط، والإرسال من نافذة التطبيق بنفس idempotencyKey.
  assert.match(provider, /window\.isSecureContext/);
  assert.match(provider, /status !== "authenticated"/);
  assert.match(provider, /register\("\/sw\.js"/);
  assert.match(provider, /syncOfflineQueue\(\)/);
  assert.match(queue, /idempotencyKey: key/);
  assert.match(queue, /e instanceof InvoicePostError \? "failed" : "pending"/);

  // CSP تسمح بالعامل والمانيفست دون توسيع connect-src.
  const { applySecurityHeaders } = await import("../src/lib/security/edge");
  const headers = new Headers();
  applySecurityHeaders(headers, false);
  const csp = headers.get("content-security-policy") ?? "";
  assert.match(csp, /worker-src 'self'/);
  assert.match(csp, /manifest-src 'self'/);
  assert.match(csp, /connect-src 'self'/);
  assert.doesNotMatch(csp, /connect-src[^\;]*https:/);

  // الملفات لا تعتمد على موارد خارجية.
  assert.doesNotMatch(sw + manifest + offline, /https?:\/\/(?!www\.w3\.org)/);

  console.log("✅ PWA: عامل خدمي آمن + مانيفست + طابور idempotent");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
