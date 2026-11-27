/** عميل بوابة ZATCA للإبلاغ والتخليص وعملية CSID */

export interface ZATCAClientConfig {
  baseUrl: string;
  /** رمز Basic المكوّن من CSID/Secret أو رمز الوصول */
  token: string;
  paths?: {
    compliance?: string;
    production?: string;
    reporting?: string;
    clearance?: string;
  };
}

export interface SubmitResult {
  ok: boolean;
  status: number;
  body: string;
  accepted?: boolean;
}

const DEFAULT_PATHS = {
  compliance: "/compliance/invoices",
  production: "/production/csid",
  reporting: "/invoices/reporting/single",
  clearance: "/invoices/clearance/single",
};

/** مهلة صارحة لكل نداء خارجي؛ غيابها يربط طلبات الخادم إلى أجل غير مسمى. */
export const ZATCA_HTTP_TIMEOUT_MS = 15_000;

function authHeaders(token: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: token.startsWith("Basic ") ? token : `Basic ${token}`,
  };
}

async function post(baseUrl: string, path: string, token: string, payload: unknown): Promise<SubmitResult> {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(ZATCA_HTTP_TIMEOUT_MS),
  });
  const body = await res.text();
  return {
    ok: res.ok,
    status: res.status,
    body,
    accepted: res.status >= 200 && res.status < 300,
  };
}

/** إبلاغ فاتورة مبسطة (المرحلة الأولى) */
export function reportInvoice(
  config: ZATCAClientConfig,
  payload: { invoiceHash: string; uuid: string; invoiceXml: string }
): Promise<SubmitResult> {
  return post(
    config.baseUrl,
    config.paths?.reporting ?? DEFAULT_PATHS.reporting,
    config.token,
    {
      invoiceHash: payload.invoiceHash,
      uuid: payload.uuid,
      invoice: Buffer.from(payload.invoiceXml, "utf8").toString("base64"),
    }
  );
}

/** تخليص فاتورة ضريبية (المرحلة الثانية) */
export function clearInvoice(
  config: ZATCAClientConfig,
  payload: { invoiceHash: string; uuid: string; invoiceXml: string; previousInvoiceHash: string }
): Promise<SubmitResult> {
  return post(
    config.baseUrl,
    config.paths?.clearance ?? DEFAULT_PATHS.clearance,
    config.token,
    {
      invoiceHash: payload.invoiceHash,
      uuid: payload.uuid,
      previousInvoiceHash: payload.previousInvoiceHash,
      invoice: Buffer.from(payload.invoiceXml, "utf8").toString("base64"),
    }
  );
}

/** طلب شهادة المطابقة (Compliance CSID) */
export function requestComplianceCSID(
  config: ZATCAClientConfig,
  payload: { csid: string; otp: string }
): Promise<SubmitResult> {
  return post(
    config.baseUrl,
    config.paths?.compliance ?? DEFAULT_PATHS.compliance,
    config.token,
    payload
  );
}
