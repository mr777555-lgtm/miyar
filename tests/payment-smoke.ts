import assert from "node:assert/strict";
import { getGateway } from "../src/lib/payments/gateway";
import { subscriptionUsable } from "../src/lib/subscriptions";

async function main() {
  process.env.PAYMENT_GATEWAY = "mock";
  process.env.PAYMENT_WEBHOOK_SECRET = "local-test-webhook-secret";

  const gateway = getGateway();
  assert.equal(gateway.id, "mock");
  assert.equal(gateway.external, false);

  const payload = JSON.stringify({ reference: "PO-TEST", status: "PAID" });
  const signature = gateway.sign(payload);
  assert.match(signature, /^[a-f0-9]{64}$/);
  assert.equal(gateway.verify(payload, signature), true);
  assert.equal(gateway.verify(payload, signature.toUpperCase()), true);
  assert.equal(gateway.verify(payload + " ", signature), false);
  assert.equal(gateway.verify(payload, null), false);
  assert.equal(gateway.verify(payload, "short"), false);

  const checkout = await gateway.createCheckout({
    reference: "PO-TEST",
    amountCents: 0,
    currency: "SAR",
    tenantName: "شركة اختبار",
  });
  assert.equal(checkout.mode, "local");
  assert.equal(checkout.checkoutUrl, "/pay/PO-TEST");

  assert.equal(subscriptionUsable(null), false);
  assert.equal(subscriptionUsable({ status: "ACTIVE", expiresAt: null }), true);
  assert.equal(subscriptionUsable({ status: "PENDING", expiresAt: null }), false);
  assert.equal(subscriptionUsable({ status: "ACTIVE", expiresAt: new Date(Date.now() - 1000) }), false);

  process.env.PAYMENT_GATEWAY = "unconfigured-provider";
  assert.equal(getGateway().external, true);
  await assert.rejects(
    getGateway().createCheckout({ reference: "PO-X", amountCents: 0, currency: "SAR", tenantName: "x" }),
    /GATEWAY_NOT_CONFIGURED/,
  );

  console.log("✅ Payment gateway/signature: OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
