import { readFile } from "node:fs/promises";
import path from "node:path";

/** جاهزية خدمة التصميم من جهة الخادم نفسه، بلا اعتماد على المتصفح. */
export async function getPumpHealth(): Promise<boolean> {
  const upstream = process.env.PUMP_SIZING_UPSTREAM ?? "http://127.0.0.1:8501";
  try {
    const response = await fetch(`${upstream}/pump/_stcore/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export type PumpRun = {
  section: string;
  quoteNo: string;
  client: string;
  tenantId: string;
  kpis: Array<{ label: string; value: string }>;
  at: string;
};

/** سجل محلي تكتبه أداة Streamlit — معزول حسب الشركة قبل عرضه في أي واجهة. */
export async function getPumpRuns(tenantId: string): Promise<PumpRun[]> {
  const file = process.env.PUMP_RUNS_FILE ?? path.join(process.cwd(), "pump-sizing", ".runtime", "runs.jsonl");
  try {
    const text = await readFile(file, "utf8");
    return text
      .split("\n")
      .filter(Boolean)
      .slice(-400)
      .reverse()
      .flatMap((line) => {
        try {
          const parsed = JSON.parse(line) as Partial<PumpRun>;
          if (parsed.tenantId !== tenantId) return [];
          if (!parsed.quoteNo || !parsed.at) return [];
          return [{
            section: String(parsed.section ?? "").slice(0, 80),
            quoteNo: String(parsed.quoteNo ?? "").slice(0, 80),
            client: String(parsed.client ?? "").slice(0, 120),
            tenantId,
            kpis: Array.isArray(parsed.kpis) ? parsed.kpis.slice(0, 5) : [],
            at: String(parsed.at ?? "").slice(0, 40),
          }];
        } catch {
          return [];
        }
      })
      .slice(0, 50);
  } catch {
    return [];
  }
}
