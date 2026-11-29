import assert from "node:assert/strict";

async function main() {
  // كل عملية اختبار منفصلة: نضبط البيئة قبل تحميل وحدة Edge
  process.env.FIREWALL_INGEST_SECRET = "test-only-secret";
  process.env.TRUST_PROXY_HOPS = "1";
  const { clientIp, ipAllowed } = await import("../src/lib/security/edge");

  const headersFor = (value: string | null) => ({
    get: (name: string) => (name === "x-forwarded-for" ? value : null),
  });

  // خلف بروكسي موثوق واحد: السلسلة [العميل، البروكسي] → نأخذ العميل لا البروكسي.
  assert.equal(clientIp(headersFor("192.168.8.42, 127.0.0.1")), "192.168.8.42");
  assert.equal(clientIp(headersFor("::ffff:192.168.8.42, 10.0.0.1")), "192.168.8.42");

  // قيمة واحدة مع قفزة موثوقة تعني تزويراً مباشراً للترويسة → فشل مغلق.
  assert.equal(clientIp(headersFor("127.0.0.1")), "unknown");
  assert.equal(clientIp(headersFor("192.168.8.42")), "unknown");
  assert.equal(clientIp(headersFor("1.2.3.4, 5.6.7.8, 9.9.9.9")), "5.6.7.8");
  assert.equal(clientIp(headersFor("<script>, 10.0.0.1")), "unknown");
  assert.equal(clientIp(headersFor("")), "unknown");

  // قواعد العنوان تعمل فعلياً عند توفر IP حقيقي
  assert.equal(ipAllowed("192.168.8.42", [], ["192.168.8.0/24"]), false);
  assert.equal(ipAllowed("192.168.9.10", [], ["192.168.8.0/24"]), true);
  assert.equal(ipAllowed("unknown", [], ["unknown"]), false);

  console.log("✅ Client IP extraction / IP rules with trusted hop: OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
