import { z } from "zod";
import { logRequestEvent } from "@/lib/security/audit";
import { getGateway } from "./gateway";
import { completePayment, type ProvisionResult } from "./provision";

const callbackSchema = z.object({
  reference: z.string().min(4).max(80),
  status: z.enum(["PAID", "FAILED"]),
});

/** Webhook والمحاكي المحلي يمرّان من نفس نقطة التحقق — لا استثناءات */
export async function applyPaymentCallback(
  rawBody: string,
  signature: string | null,
): Promise<{ ok: true; ignored?: boolean } & Partial<ProvisionResult>> {
  const gateway = getGateway();
  if (!gateway.verify(rawBody, signature)) {
    await logRequestEvent({
      type: "PAYMENT_SIGNATURE_INVALID",
      severity: "critical",
      detail: `توقيع دفع مرفوض من ${gateway.id}`,
      source: "api",
    });
    throw new Error("PAYMENT_SIGNATURE_INVALID");
  }

  const parsed = callbackSchema.safeParse(JSON.parse(rawBody));
  if (!parsed.success || parsed.data.status !== "PAID") return { ok: true, ignored: true };

  const result = await completePayment(parsed.data.reference);
  return { ok: true, ...result };
}
