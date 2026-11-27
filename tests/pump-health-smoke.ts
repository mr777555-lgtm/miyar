import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  INITIAL_PUMP_HEALTH,
  PUMP_FAILURES_BEFORE_DOWN,
  isPumpEmbedVisible,
  reducePumpHealth,
  type PumpHealthState,
} from "../src/lib/pump/health";

const root = path.resolve(__dirname, "..");

async function main() {
  const ready: PumpHealthState = { status: "ready", failures: 0 };

  // الفحص الدوري الناجح لا يغيّر الحالة — لا تفكيك للإطار أثناء الكتابة.
  assert.deepEqual(reducePumpHealth(ready, "CHECK_OK"), ready);
  assert.equal(isPumpEmbedVisible(reducePumpHealth(ready, "CHECK_OK")), true);

  // فشل عابر خلفي لا يُظهر "جارٍ الفحص" ولا يُفكّك iframe.
  const afterOneFailure = reducePumpHealth(ready, "CHECK_FAILED");
  assert.equal(afterOneFailure.status, "ready");
  assert.equal(afterOneFailure.failures, 1);
  assert.equal(isPumpEmbedVisible(afterOneFailure), true);

  // نجاح لاحق يعيد العدّاد إلى الصفر ويبقي الأداة مرئية.
  assert.deepEqual(reducePumpHealth(afterOneFailure, "CHECK_OK"), ready);

  // الفشل المتكرر فقط يُنزل الخدمة (fail closed بعد حد معلوم).
  let state = ready;
  for (let i = 1; i < PUMP_FAILURES_BEFORE_DOWN; i += 1) {
    state = reducePumpHealth(state, "CHECK_FAILED");
    assert.equal(state.status, "ready");
  }
  state = reducePumpHealth(state, "CHECK_FAILED");
  assert.equal(state.status, "down");
  assert.equal(isPumpEmbedVisible(state), false);

  // الفحص الصريح (تحميل أول/إعادة محاولة) هو فقط الذي يُظهر حالة الانتظار.
  const checking = reducePumpHealth(INITIAL_PUMP_HEALTH, "CHECK_STARTED");
  assert.equal(checking.status, "checking");
  assert.equal(isPumpEmbedVisible(checking), false);
  assert.equal(reducePumpHealth(checking, "CHECK_FAILED").status, "down");
  assert.equal(reducePumpHealth(state, "CHECK_STARTED").status, "checking");

  // السبب الأشيع لظهور "مكتب التصميم غير مشغّل" هو إقلاع التطبيق وحده دون
  // خدمة Streamlit؛ يجب أن يضمن مشغّل التطبيق إقلاعها تلقائياً.
  const runApp = await readFile(path.join(root, "scripts", "run-app.cmd"), "utf8");
  assert.ok(runApp.includes("8501"), "مشغّل التطبيق يفحص منفذ مكتب التصميم");
  assert.ok(runApp.includes("run-pump.cmd"), "مشغّل التطبيق يقلع خدمة التصميم عند غيابها");

  console.log("✅ Pump health: الفحص الدوري صامت ومشغّل التطبيق يقلع مكتب التصميم");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
