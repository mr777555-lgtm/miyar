import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { dateKeyOf, EXCHANGE_RATE_LIMITS, isDateKey, normalizeCurrency, BASE_CURRENCY } from "@/lib/exchange-rates";
import { HttpError } from "@/lib/errors";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

const setSchema = z.object({
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, "رمز العملة يجب أن يتكوّن من 3 أحرف"),
  rateToSar: z.coerce.number().finite().positive(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "التاريخ يجب أن يكون YYYY-MM-DD"),
  source: z.string().trim().min(1, "مصدر السعر مطلوب").max(EXCHANGE_RATE_LIMITS.maxSource),
  note: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().optional(),
});

const deactivateSchema = z.object({
  id: z.string().uuid(),
  idempotencyKey: z.string().optional(),
});

/** GET /api/exchange-rates — كل الأسعار، أو ?date=YYYY-MM-DD لخيارات المستندات */
export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const rawDate = new URL(request.url).searchParams.get("date");
    if (rawDate && !isDateKey(rawDate)) throw new HttpError(422, "تاريخ السعر غير صالح", "EXCHANGE_RATE_DATE_INVALID");
    const rates = await prisma.exchangeRate.findMany({
      where: { tenantId: user.tenantId },
      orderBy: [{ currency: "asc" }, { effectiveDate: "desc" }],
      select: {
        id: true, currency: true, rateToSar: true, effectiveDate: true,
        source: true, note: true, isActive: true, createdAt: true,
      },
    });
    if (!rawDate) return NextResponse.json({ rates });

    // خيار واحد لكل عملة: أحدث سعر ساري بتاريخ المستند، والريال دائماً متاح بمعامل 1.
    const byCurrency = new Map<string, (typeof rates)[number]>();
    for (const row of rates) {
      if (!row.isActive || dateKeyOf(row.effectiveDate) > rawDate) continue;
      if (!byCurrency.has(row.currency)) byCurrency.set(row.currency, row);
    }
    const options = [
      { currency: BASE_CURRENCY, rateToSar: 1, effectiveDate: null, source: null },
      ...[...byCurrency.values()]
        .filter((row) => row.currency !== BASE_CURRENCY)
        .map((row) => ({
          currency: row.currency,
          rateToSar: Number(row.rateToSar),
          effectiveDate: dateKeyOf(row.effectiveDate),
          source: row.source,
        })),
    ];
    return NextResponse.json({ options });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/exchange-rates — تثبيت سعر جديد بمصدره؛ لا توجد أسعار تلقائية */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "settings.manage" });
    const raw = await request.json().catch(() => ({}));
    const parsed = setSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات السعر غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const body = parsed.data;
    const currency = normalizeCurrency(body.currency);
    if (!currency) throw new HttpError(422, "رمز العملة غير صالح", "CURRENCY_INVALID");
    if (currency === BASE_CURRENCY) {
      throw new HttpError(422, "عملة الأساس SAR لا تحتاج سعر تحويل", "EXCHANGE_RATE_BASE_IMMUTABLE");
    }
    if (!isDateKey(body.effectiveDate)) throw new HttpError(422, "تاريخ السعر غير صالح", "EXCHANGE_RATE_DATE_INVALID");
    if (body.rateToSar < EXCHANGE_RATE_LIMITS.minRate || body.rateToSar > EXCHANGE_RATE_LIMITS.maxRate) {
      throw new HttpError(422, "السعر المُثبَّت للعملة غير صالح", "EXCHANGE_RATE_INVALID");
    }
    const idemKey = readIdempotencyKey(body.idempotencyKey ?? request.headers.get("idempotency-key"));

    const { value, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "exchangeRate.set", async () => {
        const rate = await tx.exchangeRate.upsert({
          where: {
            tenantId_currency_effectiveDate: {
              tenantId: user.tenantId,
              currency,
              effectiveDate: new Date(`${body.effectiveDate}T00:00:00Z`),
            },
          },
          create: {
            tenantId: user.tenantId,
            currency,
            rateToSar: body.rateToSar,
            effectiveDate: new Date(`${body.effectiveDate}T00:00:00Z`),
            source: body.source,
            note: body.note ?? null,
            isActive: true,
            createdById: user.id,
          },
          update: {
            rateToSar: body.rateToSar,
            source: body.source,
            note: body.note ?? null,
            isActive: true,
            createdById: user.id,
          },
        });
        await logRequestEvent({
          tenantId: user.tenantId,
          type: "EXCHANGE_RATE_SET",
          severity: "info",
          detail: `تثبيت ${currency} مقابل ${body.rateToSar} ريال اعتباراً من ${body.effectiveDate} — المصدر: ${body.source}`,
          source: "api",
        });
        return { rate };
      }),
    );
    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}

/** PATCH /api/exchange-rates — إيقاف سعر فقط؛ لا يُعدَّل سعر مستندات سابقة */
export async function PATCH(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "settings.manage" });
    const parsed = deactivateSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "معرّف السعر غير صالح" }, { status: 422 });
    const idemKey = readIdempotencyKey(parsed.data.idempotencyKey ?? request.headers.get("idempotency-key"));
    const { value, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "exchangeRate.deactivate", async () => {
        const existing = await tx.exchangeRate.findFirst({ where: { id: parsed.data.id, tenantId: user.tenantId } });
        if (!existing) throw new HttpError(404, "السعر المُثبَّت غير موجود", "EXCHANGE_RATE_NOT_FOUND");
        const rate = await tx.exchangeRate.update({ where: { id: existing.id }, data: { isActive: false } });
        await logRequestEvent({
          tenantId: user.tenantId,
          type: "EXCHANGE_RATE_DEACTIVATED",
          severity: "warning",
          detail: `إيقاف السعر ${existing.currency} بتاريخ ${dateKeyOf(existing.effectiveDate)}`,
          source: "api",
        });
        return { rate };
      }),
    );
    return NextResponse.json({ ...value, replayed });
  } catch (error) {
    return apiError(error);
  }
}
