/**
 * حالة جاهزية مكتب التصميم.
 *
 * القاعدة المهمة: الفحص الدوري لا يغيّر الحالة أبداً إلى "checking"، لأن ذلك
 * يُفكّك iframe أداة Streamlit ويعيد تحميله فيفقد المستخدم ما كتبه أثناء العمل.
 * حالة "checking" تظهر فقط عند التحميل الأول أو إعادة المحاولة بقرار صريح من المستخدم.
 */

export type PumpHealthStatus = "checking" | "ready" | "down";
export type PumpHealthState = { status: PumpHealthStatus; failures: number };
export type PumpHealthEvent = "CHECK_STARTED" | "CHECK_OK" | "CHECK_FAILED";

/** فشل متكرر فقط يُخرج الأداة من الخدمة؛ نبضة عابرة لا تُقفل المحرّر */
export const PUMP_FAILURES_BEFORE_DOWN = 3;

export const INITIAL_PUMP_HEALTH: PumpHealthState = { status: "checking", failures: 0 };

export function reducePumpHealth(state: PumpHealthState, event: PumpHealthEvent): PumpHealthState {
  switch (event) {
    case "CHECK_STARTED":
      return { status: "checking", failures: 0 };
    case "CHECK_OK":
      return { status: "ready", failures: 0 };
    case "CHECK_FAILED": {
      const failures = state.failures + 1;
      const down = state.status === "checking" || failures >= PUMP_FAILURES_BEFORE_DOWN;
      return { status: down ? "down" : state.status, failures };
    }
  }
}

/** الـ iframe يبقى موصولاً ما دامت الخدمة جاهزة — حتى أثناء فحص خلفي فاشل عابر */
export function isPumpEmbedVisible(state: PumpHealthState): boolean {
  return state.status === "ready";
}
