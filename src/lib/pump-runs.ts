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

export type PumpQuoteItem = {
  itemName: string;
  description: string;
  quantity: number;
  unitPrice: number;
};

export type PumpRun = {
  section: string;
  quoteNo: string;
  client: string;
  tenantId: string;
  kpis: Array<{ label: string; value: string }>;
  priced: boolean;
  netTotal: number;
  quoteItems: PumpQuoteItem[];
  at: string;
};

function cleanKpis(value: unknown): Array<{ label: string; value: string }> {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 5).flatMap((raw) => {
    const row = raw as Partial<{ label: string; value: string }>;
    const label = String(row?.label ?? "").trim().slice(0, 80);
    const text = String(row?.value ?? "").trim().slice(0, 80);
    return label && text ? [{ label, value: text }] : [];
  });
}

/** بنود مكتب التصميم تُقرأ من سجل محلي، وتُنظَّف قبل أي استخدام في مستند مالي. */
function cleanQuoteItems(value: unknown): PumpQuoteItem[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((raw) => {
    const item = raw as Partial<PumpQuoteItem>;
    const itemName = String(item?.itemName ?? "").trim().slice(0, 120);
    const description = String(item?.description ?? "").trim().slice(0, 300);
    const unitPrice = Number(item?.unitPrice);
    if (!itemName || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1_000_000_000) return [];
    return [{ itemName, description, quantity: 1, unitPrice }];
  });
}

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
          const net = Number(parsed.netTotal);
          return [{
            section: String(parsed.section ?? "").slice(0, 80),
            quoteNo: String(parsed.quoteNo ?? "").slice(0, 80),
            client: String(parsed.client ?? "").slice(0, 120),
            tenantId,
            kpis: cleanKpis(parsed.kpis),
            priced: Boolean(parsed.priced),
            netTotal: Number.isFinite(net) && net >= 0 ? net : 0,
            quoteItems: cleanQuoteItems(parsed.quoteItems),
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
