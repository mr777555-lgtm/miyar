import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { apiError } from "../src/lib/api";
import { branchScopeDecision } from "../src/lib/branch-scope";
import {
  applyBranchCapabilities,
  DEFAULT_CAPABILITIES,
} from "../src/lib/capabilities";
import { reportInvoice, ZATCA_HTTP_TIMEOUT_MS } from "../src/lib/zatca/client";
import { submissionDecision, submissionOutcomeStatus } from "../src/lib/zatca/submission-guard";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

const BRANCH_A = "11111111-1111-4111-8111-111111111111";
const BRANCH_B = "22222222-2222-4222-8222-222222222222";

async function main() {
  // 1) منع الإرسال المزدوج: أي نتيجة غير مرفوضة صراحةً تمنع محاولة جديدة.
  assert.equal(submissionDecision([]), "ALLOW");
  assert.equal(submissionDecision([{ status: "REJECTED" }]), "ALLOW");
  assert.equal(submissionDecision([{ status: "REJECTED" }, { status: "REJECTED" }]), "ALLOW");
  assert.equal(submissionDecision([{ status: "PENDING" }]), "IN_DOUBT");
  assert.equal(submissionDecision([{ status: "SENT" }]), "IN_DOUBT");
  assert.equal(submissionDecision([{ status: "ERROR" }]), "IN_DOUBT");
  assert.equal(submissionDecision([{ status: "WARNING" }]), "IN_DOUBT");
  assert.equal(submissionDecision([{ status: "ACCEPTED" }]), "ALREADY");
  assert.equal(submissionDecision([{ status: "WARNING" }, { status: "ACCEPTED" }]), "ALREADY");
  assert.equal(submissionOutcomeStatus({ accepted: true, status: 200 }), "ACCEPTED");
  assert.equal(submissionOutcomeStatus({ accepted: false, status: 400 }), "REJECTED");
  assert.equal(submissionOutcomeStatus({ accepted: false, status: 500 }), "ERROR");
  assert.equal(submissionOutcomeStatus({ accepted: false, status: 503 }), "ERROR");

  const submit = await source("src/lib/zatca/submit.ts");
  assert.ok(submit.includes("pg_advisory_xact_lock"), "الحجز يجب أن يكون تحت قفل ذري");
  const pendingAt = submit.indexOf('status: "PENDING"');
  const externalAt = submit.indexOf("clearInvoice(config");
  assert.ok(pendingAt > 0 && externalAt > pendingAt, "يُكتب PENDING قبل النداء الخارجي");
  assert.ok(submit.includes("ZATCA_ALREADY_SUBMITTED"));
  assert.ok(submit.includes("ZATCA_SUBMISSION_IN_DOUBT"));
  assert.ok(submit.includes("ZATCA_GATEWAY_UNAVAILABLE"));

  // 2) نطاق الفرع: صلاحية صريحة في المصفوفة، وتقاطع صارح مع قيود الفرع.
  assert.deepEqual(branchScopeDecision(false, BRANCH_A, BRANCH_B), { allowed: false });
  assert.deepEqual(branchScopeDecision(false, BRANCH_A, BRANCH_A), { allowed: true, branchId: BRANCH_A });
  assert.deepEqual(branchScopeDecision(false, BRANCH_A), { allowed: true, branchId: BRANCH_A });
  assert.deepEqual(branchScopeDecision(false, null), { allowed: false });
  assert.deepEqual(branchScopeDecision(true, BRANCH_A, BRANCH_B), { allowed: true, branchId: BRANCH_B });
  assert.deepEqual(branchScopeDecision(true, BRANCH_A), { allowed: true });

  assert.equal(DEFAULT_CAPABILITIES.ADMIN["branches.viewAll"], true);
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["branches.viewAll"], true);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["branches.viewAll"], false);
  assert.equal(DEFAULT_CAPABILITIES.BRANCH_MANAGER["branches.viewAll"], false);
  const scoped = applyBranchCapabilities(DEFAULT_CAPABILITIES.ACCOUNTANT, {
    "branches.viewAll": false,
  });
  assert.equal(scoped["branches.viewAll"], false, "قيد الفرع يمنع العرض الكلي ولا يوسّعه");

  for (const file of [
    "src/app/api/inventory/route.ts",
    "src/app/api/products/route.ts",
    "src/app/api/invoices/route.ts",
    "src/app/api/invoices/[id]/xml/route.ts",
    "src/app/api/accounting/vouchers/route.ts",
  ]) {
    assert.ok((await source(file)).includes("resolveBranchReadScope"), `${file} يحتاج نطاق فرع`);
  }
  const vouchers = await source("src/app/api/accounting/vouchers/route.ts");
  assert.ok(vouchers.includes("assertOwned(user.tenantId, { branch: [rawBranchId]"));
  const products = await source("src/app/api/products/route.ts");
  assert.ok(products.includes("purchasePrice: _purchasePrice"), "سعر التكلفة لا يُعرض للجميع");

  // 3) مهلة صارحة على كل نداء خارجي إلى بوابة ZATCA.
  assert.equal(ZATCA_HTTP_TIMEOUT_MS, 15_000);
  assert.ok((await source("src/lib/zatca/client.ts")).includes("AbortSignal.timeout(ZATCA_HTTP_TIMEOUT_MS)"));
  let captured: RequestInit | undefined;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    captured = init;
    return new Response(JSON.stringify({ accepted: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const result = await reportInvoice(
      { baseUrl: "http://127.0.0.1:1", token: "Basic test" },
      { invoiceHash: "hash", uuid: "uuid", invoiceXml: "<Invoice/>" },
    );
    assert.equal(result.status, 200);
    assert.ok(captured?.signal instanceof AbortSignal, "يجب تمرير إشارة المهلة إلى fetch");
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 4) سجل الأخطاء لا يحمل نص الاستثناء الخام.
  const originalConsoleError = console.error;
  const logs: unknown[][] = [];
  console.error = (...args: unknown[]) => { logs.push(args); };
  let response: Response;
  try {
    response = apiError(new Error("super-secret-error-text"));
  } finally {
    console.error = originalConsoleError;
  }
  assert.equal(response.status, 500);
  const logged = JSON.stringify(logs);
  assert.ok(!logged.includes("super-secret-error-text"), "لا تُسجَّل رسالة الاستثناء الخام");
  assert.ok(logged.includes("Error"), "يُسجَّل نوع الاستثناء فقط");

  console.log("✅ Security findings: منع التكرار، نطاق الفرع، المهلة، وتنقيح السجل");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
