import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { SalesOrderStatus } from "@prisma/client";
import {
  ALLOWED_ORDER_TRANSITIONS,
  AUTO_ORDER_STATUSES,
  canTransition,
  isManualOrderStatus,
  reservationDelta,
} from "../src/lib/sales-orders";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

function main() {
  // انتقالات مغلقة: لا عودة من نهائي، ولا قفز إلى حالات الفوترة يدويًا
  assert.equal(canTransition("DRAFT", "CONFIRMED"), true);
  assert.equal(canTransition("DRAFT", "CANCELLED"), true);
  assert.equal(canTransition("DRAFT", "DELIVERED"), false);
  assert.equal(canTransition("CONFIRMED", "CANCELLED"), true);
  assert.equal(canTransition("CONFIRMED", "INVOICED"), false, "الفوترة تتم عبر مسار الفاتورة فقط");
  assert.equal(canTransition("PARTIALLY_INVOICED", "CANCELLED"), false);
  assert.equal(canTransition("INVOICED", "DELIVERED"), true);
  assert.equal(canTransition("INVOICED", "DRAFT"), false);
  assert.equal(canTransition("DELIVERED", "CONFIRMED"), false);
  assert.equal(canTransition("CANCELLED", "DRAFT"), false);

  for (const status of ["INVOICED", "PARTIALLY_INVOICED"] as SalesOrderStatus[]) {
    assert.equal(isManualOrderStatus(status), false);
    assert.ok(AUTO_ORDER_STATUSES.includes(status));
  }
  assert.equal(isManualOrderStatus("SENT"), false, "SENT حالة عرض سعر لا أمر بيع");
  assert.equal(isManualOrderStatus("CONFIRMED"), true);

  // الحجز: زيادة عند التأكيد، نقص عند الإلغاء من مؤكد، ولا شيء بخلاف ذلك
  assert.equal(reservationDelta("DRAFT", "CONFIRMED"), 1);
  assert.equal(reservationDelta("CONFIRMED", "CANCELLED"), -1);
  assert.equal(reservationDelta("DRAFT", "CANCELLED"), 0, "مسودة غير محجوزة");
  assert.equal(reservationDelta("INVOICED", "DELIVERED"), 0);
  assert.equal(reservationDelta("CONFIRMED", "PARTIALLY_INVOICED"), 0);

  // كل حالة في المصفوفة معرّفة ولا توجد حالات قابلة للوصول من نهائية
  for (const [from, targets] of Object.entries(ALLOWED_ORDER_TRANSITIONS)) {
    for (const to of targets) {
      assert.ok(isManualOrderStatus(to) || AUTO_ORDER_STATUSES.includes(to as SalesOrderStatus), `${from}→${to}`);
      assert.notEqual(from, to);
    }
  }
}

async function mainAsync() {
  main();
  const convert = await source("src/app/api/quotations/[id]/convert/route.ts");
  assert.ok(convert.includes("pg_advisory_xact_lock"));
  assert.ok(convert.includes("withIdempotency"));
  const idemStart = convert.indexOf("withIdempotency(tx");
  const statusCheck = convert.indexOf('["CANCELLED", "REJECTED", "EXPIRED", "CONVERTED"].includes(quote.status)');
  assert.ok(idemStart > 0 && statusCheck > idemStart, "فحص الحالة يجب أن يكون داخل withIdempotency/Mعاملة");

  const invoice = await source("src/app/api/sales-orders/[id]/invoice/route.ts");
  assert.ok(invoice.includes("withIdempotency"));
  assert.ok(invoice.includes("pg_advisory_xact_lock"));

  const patch = await source("src/app/api/sales-orders/[id]/route.ts");
  assert.ok(patch.includes("canTransition(order.status, next)"));
  assert.ok(patch.includes("pg_advisory_xact_lock"));
  assert.ok(patch.includes("order.invoices.length > 0"));
  assert.ok(patch.includes("delta === 1 || order.stockReserved"), "أول تأكيد يجب أن يحجز المخزون فعلياً");

  const idem = await source("src/lib/idempotency.ts");
  assert.ok(idem.includes("pg_advisory_xact_lock(hashtext("));
  assert.ok(idem.includes("existing.result as unknown as T"));

  console.log("✅ Sales-order transitions / reservation / idempotency: OK");
}

mainAsync().catch((error) => {
  console.error(error);
  process.exit(1);
});
