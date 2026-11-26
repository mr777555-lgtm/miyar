import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { findStockShortage } from "../src/lib/stock";

const root = path.resolve(__dirname, "..");

async function main() {
  const rows = [
    { id: "s1", productId: "p1", quantity: "10", reserved: "4" },
    { id: "s2", productId: "p2", quantity: "3", reserved: "0" },
  ];

  // البيع المباشر يحترم المحجوز.
  assert.deepEqual(findStockShortage([{ productId: "p1", quantity: 7 }], rows, true), {
    productId: "p1", available: 6, requested: 7,
  });
  assert.equal(findStockShortage([{ productId: "p1", quantity: 6 }], rows, true), null);

  // فوترة أمر محجوز تستهلك الكمية المحجوزة نفسها.
  assert.equal(findStockShortage([{ productId: "p1", quantity: 10 }], rows, false), null);
  assert.deepEqual(findStockShortage([{ productId: "p2", quantity: 4 }], rows, false), {
    productId: "p2", available: 3, requested: 4,
  });

  // الأصناف غير المتتبَّعة مخزنياً لا تمنع الإصدار ولا تُنشأ لها حركة وهمية.
  assert.equal(findStockShortage([{ productId: "service", quantity: 2 }], rows, true), null);
  assert.equal(findStockShortage([{ productId: null, quantity: 2 }], rows, true), null);

  const invoiceCode = await readFile(path.join(root, "src/lib/zatca/index.ts"), "utf8");
  assert.ok(invoiceCode.includes("loadStockForSale("), "الفحص يجب أن يكون داخل معاملة الإصدار");
  assert.ok(!invoiceCode.includes("stock.updateMany"), "لا خصم أعمى دون فحص الرصيد");
  const directRoute = await readFile(path.join(root, "src/app/api/invoices/route.ts"), "utf8");
  assert.ok(directRoute.includes("respectReservation: true"));
  const orderRoute = await readFile(
    path.join(root, "src/app/api/sales-orders/[id]/invoice/route.ts"), "utf8",
  );
  assert.ok(orderRoute.includes("respectReservation: false"));

  console.log("✅ Stock: منع الرصيد السالب والحركات الوهمية + احترام الحجز في البيع المباشر");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
