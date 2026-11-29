/* ============================================================
   طابور مبيعات B2C غير المتصل — منطق مشترك بين صفحة POS والعامل الخدمي.
   يعمل في المتصفح فقط (IndexedDB + fetch same-origin).
   لا يُخزَّن أي ردّ API في ذاكرة التخزين المؤقت؛ idempotencyKey يمنع التكرار.
   ============================================================ */

export type InvoicePayload = {
  type: "SIMPLIFIED";
  paymentMethod: string;
  pricesIncludeVat: boolean;
  lines: Array<{
    productId: string;
    name: string;
    code: string | null;
    quantity: number;
    unitPrice: number;
    taxRate: number;
  }>;
};

export type InvoiceResult = {
  invoiceId: string;
  invoiceNumber: string;
  qrBase64: string;
  invoiceHash: string;
  totalIncludingVat?: number;
};

export type QueueStatus = "pending" | "syncing" | "failed";

export type QueuedSale = {
  key: string;
  payload: InvoicePayload;
  createdAt: string;
  label: string;
  total: number;
  status: QueueStatus;
  attempts: number;
  lastError?: string;
  /** حد الإبلاغ خلال 24 ساعة للفواتير المبسطة (ZATCA Detailed Guideline) */
  dueAt: string;
};

export type QueueSyncResult = {
  synced: number;
  skipped: number;
  remaining: number;
  last: InvoiceResult | null;
};

export const QUEUE_CHANGED_EVENT = "miyaar:queue-changed";
export const QUEUE_SYNC_STARTED_EVENT = "miyaar:queue-sync-started";
export const QUEUE_SYNCED_EVENT = "miyaar:queue-synced";
/** يرسله العامل الخدمي للتبويبات المفتوحة عند عودة الشبكة أو Background Sync */
export const SYNC_QUEUE_EVENT = "miyaar:sync-queue";
export const SYNC_TAG = "miyaar-queue-sync";

const DB_NAME = "miyar-pos";
const STORE = "offline-sales";
const REPORT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** رفض من الخادم (4xx/5xx) ≠ انقطاع شبكة: الأول لا يُعاد تلقائياً */
export class InvoicePostError extends Error {
  constructor(message: string, readonly httpStatus?: number) {
    super(message);
    this.name = "InvoicePostError";
  }
}

function emit(name: string, detail?: unknown) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    detail === undefined ? new Event(name) : new CustomEvent(name, { detail }),
  );
}

export function newQueuedSale(key: string, payload: InvoicePayload, label: string, total: number): QueuedSale {
  const createdAt = new Date().toISOString();
  return {
    key, payload, label, total, createdAt,
    status: "pending",
    attempts: 0,
    dueAt: new Date(Date.now() + REPORT_WINDOW_MS).toISOString(),
  };
}

export function remainingLabel(dueAt: string): string {
  const ms = new Date(dueAt).getTime() - Date.now();
  if (ms <= 0) return "تجاوز مهلة 24 ساعة — أرسل الآن";
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `متبقٍ ${hours} س ${minutes} د` : `متبقٍ ${minutes} د`;
}

// ---------- IndexedDB ----------
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "key" });
      }
      // ترقية سجلات الإصدار 1: حالة/محاولات/موعد 24 ساعة للقديمة
      const upgradeTx = req.transaction;
      if (upgradeTx) {
        const store = upgradeTx.objectStore(STORE);
        const old = store.getAll();
        old.onsuccess = () => {
          for (const row of (old.result ?? []) as Array<Partial<QueuedSale> & { key: string; createdAt: string }>) {
            if (row.status) continue;
            store.put({
              ...row,
              status: "pending",
              attempts: 0,
              dueAt: new Date(new Date(row.createdAt).getTime() + REPORT_WINDOW_MS).toISOString(),
            } as QueuedSale);
          }
        };
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbAll(): Promise<QueuedSale[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    req.onsuccess = () => resolve((req.result ?? []) as QueuedSale[]);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(sale: QueuedSale): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readwrite").objectStore(STORE).put(sale);
    req.onsuccess = () => { emit(QUEUE_CHANGED_EVENT); resolve(); };
    req.onerror = () => reject(req.error);
  });
}

async function dbDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readwrite").objectStore(STORE).delete(key);
    req.onsuccess = () => { emit(QUEUE_CHANGED_EVENT); resolve(); };
    req.onerror = () => reject(req.error);
  });
}

export async function listQueue(): Promise<QueuedSale[]> {
  const rows = await dbAll();
  // أي عملية توقفت أثناء الإرسال (إغلاق صفحة/تعليق شبكة) تعود إلى الطابور بدل البقاء syncing للأبد.
  let resumed = false;
  for (const sale of rows) {
    if (sale.status !== "syncing") continue;
    await dbPut({ ...sale, status: "pending", lastError: "استُؤنفت بعد توقف الإرسال" });
    resumed = true;
  }
  return resumed ? dbAll() : rows;
}

export async function enqueueSale(sale: QueuedSale): Promise<QueuedSale[]> {
  await dbPut(sale);
  return dbAll();
}

/** إعادة الحالات المرفوضة إلى الطابور بقرار من المستخدم (لا تلقائياً) */
export async function retryFailedSales(): Promise<QueuedSale[]> {
  const rows = await dbAll();
  for (const sale of rows) {
    if (sale.status !== "failed") continue;
    await dbPut({ ...sale, status: "pending", lastError: undefined });
  }
  return dbAll();
}

export async function postInvoice(payload: InvoicePayload, key: string): Promise<InvoiceResult> {
  const res = await fetch("/api/invoices", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, idempotencyKey: key }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new InvoicePostError(data.error ?? `طلب غير ناجح (${res.status})`, res.status);
  }
  return data as InvoiceResult;
}

/** قفل داخل الوحدة: لا تُرسل نفس الدفعة مرتين حتى لو نادى POS والعامل الخدمي معاً */
let flushing = false;

export async function syncOfflineQueue(): Promise<QueueSyncResult> {
  const empty: QueueSyncResult = { synced: 0, skipped: 0, remaining: 0, last: null };
  if (flushing || typeof navigator === "undefined" || !navigator.onLine) return empty;

  const items = (await dbAll())
    .filter((item) => item.status !== "failed" && item.status !== "syncing")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!items.length) return empty;

  flushing = true;
  emit(QUEUE_SYNC_STARTED_EVENT);
  let synced = 0;
  let last: InvoiceResult | null = null;
  try {
    for (const item of items) {
      const inFlight: QueuedSale = { ...item, status: "syncing", attempts: item.attempts + 1 };
      await dbPut(inFlight);
      try {
        last = await postInvoice(item.payload, item.key);
        await dbDelete(item.key);
        synced += 1;
      } catch (e) {
        // فشل الشبكة يبقى pending للإعادة؛ رفض HTTP يُوسَم failed للمراجعة البشرية
        await dbPut({
          ...inFlight,
          status: e instanceof InvoicePostError ? "failed" : "pending",
          lastError: e instanceof Error ? e.message : String(e),
        });
        break; // الحفاظ على الترتيب: لا نتخطى فاتورة فاشلة
      }
    }
    const result: QueueSyncResult = {
      synced,
      skipped: items.length - synced,
      remaining: (await dbAll()).length,
      last,
    };
    emit(QUEUE_SYNCED_EVENT, result);
    return result;
  } finally {
    flushing = false;
  }
}
