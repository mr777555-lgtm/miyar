import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

const schema = z.object({
  name: z.string().min(1),
  nameAr: z.string().optional(),
  type: z.enum(["INDIVIDUAL", "BUSINESS"]).optional(),
  vatNumber: z.string().optional().nullable(),
  crNumber: z.string().optional().nullable(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  address: z.string().optional(),
  city: z.string().optional(),
});

export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "customers.view" });
    const customers = await prisma.customer.findMany({
      where: { tenantId: user.tenantId, isActive: true },
      orderBy: { name: "asc" },
      take: 200,
    });
    return NextResponse.json({ customers });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT", "CASHIER"], { capability: "customers.manage" });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const data = parsed.data;
    if (data.type === "BUSINESS" && !data.vatNumber) {
      return NextResponse.json({ error: "العميل الشركة يحتاج رقمًا ضريبيًا" }, { status: 422 });
    }
    const customer = await prisma.customer.create({
      data: { ...data, tenantId: user.tenantId, email: data.email || null },
    });
    return NextResponse.json(customer, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
