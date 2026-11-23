import { Prisma, type VoucherStatus, type VoucherType } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import {
  createVoucherTx,
  listVouchers,
  type SerializedVoucher,
} from "@/lib/accounting/vouchers";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { requestContext } from "@/lib/security/audit";
import { assertOwned } from "@/lib/tenant";

const createSchema = z.object({
  type: z.enum(["RECEIPT", "PAYMENT"]),
  accountKind: z.enum(["CASH", "BANK"]).default("CASH"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "التاريخ غير صالح"),
  accountId: z.string().uuid(),
  counterAccountId: z.string().uuid(),
  customerId: z.string().uuid().nullable().optional(),
  partyName: z.string().trim().min(2, "اسم الطرف قصير جداً").max(160),
  amount: z.coerce.number().positive("المبلغ يجب أن يكون أكبر من صفر").max(999_999_999_999.99),
  method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "APPLE_PAY", "OTHER"]).default("CASH"),
  reference: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  idempotencyKey: z.string().min(8).max(120).optional(),
});

const voucherTypes: VoucherType[] = ["RECEIPT", "PAYMENT"];
const voucherStatuses: VoucherStatus[] = ["POSTED", "CANCELLED"];

/** GET /api/accounting/vouchers — سندات القبض والصرف */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "accounting.view" });
    const params = new URL(request.url).searchParams;
    const rawType = params.get("type");
    const rawStatus = params.get("status");
    const type = voucherTypes.find((item) => item === rawType);
    const status = voucherStatuses.find((item) => item === rawStatus);
    const rawKind = params.get("accountKind");
    const accountKind = rawKind === "CASH" || rawKind === "BANK" ? rawKind : undefined;
    const branchId = params.get("branchId") || undefined;
    const userId = params.get("userId") || undefined;
    const vouchers = await listVouchers(user.tenantId, {
      type,
      status,
      accountKind,
      branchId,
      userId,
    });
    return NextResponse.json({ vouchers });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/accounting/vouchers — إنشاء سند وقيده المحاسبي في معاملة واحدة */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.manage" });
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((issue) => issue.message)
        .filter((item, index, all) => all.indexOf(item) === index)
        .join("، ");
      return NextResponse.json(
        { error: message || "بيانات السند غير صالحة", details: parsed.error.flatten() },
        { status: 422 },
      );
    }

    const body = parsed.data;
    const branchId = user.branchId;
    if (!branchId) throw new Error("VOUCHER_BRANCH_REQUIRED");
    await assertOwned(user.tenantId, {
      account: [body.accountId, body.counterAccountId],
      customer: [body.customerId],
    });
    const audit = await requestContext();

    const voucher = await prisma.$transaction(async (tx) => {
      if (body.idempotencyKey) {
        const existing = await tx.idempotencyKey.findUnique({
          where: { tenantId_key: { tenantId: user.tenantId, key: body.idempotencyKey } },
          select: { result: true },
        });
        if (existing) return existing.result as unknown as SerializedVoucher;
        await tx.idempotencyKey.create({
          data: { tenantId: user.tenantId, key: body.idempotencyKey, result: {} },
        });
      }

      const saved = await createVoucherTx(
        tx,
        {
          tenantId: user.tenantId,
          type: body.type,
          accountKind: body.accountKind,
          branchId,
          date: body.date,
          accountId: body.accountId,
          counterAccountId: body.counterAccountId,
          customerId: body.customerId,
          partyName: body.partyName,
          amount: body.amount,
          method: body.method,
          reference: body.reference,
          description: body.description,
          createdById: user.id,
        },
        audit,
      );

      if (body.idempotencyKey) {
        await tx.idempotencyKey.update({
          where: { tenantId_key: { tenantId: user.tenantId, key: body.idempotencyKey } },
          data: { result: saved as unknown as Prisma.InputJsonValue },
        });
      }
      return saved;
    });

    return NextResponse.json(voucher, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
