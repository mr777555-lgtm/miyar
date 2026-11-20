import assert from "node:assert/strict";

async function main() {
  // يجب ضبطه قبل استيراد وحدة Edge لأنها ترفض غيابه عند التحميل
  process.env.FIREWALL_INGEST_SECRET = "test-only-secret";
  delete process.env.TRUST_PROXY_HOPS;

  const { clientIp, ipMatches } = await import("../src/lib/security/edge");

  assert.equal(ipMatches("192.168.1.0/24", "192.168.1.42"), true);
  assert.equal(ipMatches("192.168.1.0/24", "192.168.2.1"), false);
  assert.equal(ipMatches("2001:db8::/32", "2001:db8:1::5"), true);
  assert.equal(ipMatches("2001:db8::/32", "2001:db9::1"), false);
  assert.equal(ipMatches("2001:db8::/129", "2001:db8::1"), false);
  assert.equal(ipMatches("2001:db8::1", "2001:0db8:0:0:0:0:0:1"), true);
  assert.equal(ipMatches("192.168.1.0/24", "::ffff:192.168.1.5"), true);

  assert.equal(clientIp({ get: () => "203.0.113.9" }), "unknown");
  console.log("✅ Firewall: IPv4/IPv6 CIDR + fail-closed client IP");
  console.log("\n🎉 جميع اختبارات جدار الحماية نجحت");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
