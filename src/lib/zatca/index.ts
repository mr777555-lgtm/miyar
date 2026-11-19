import type { PaymentMethod } from "@prisma/client";
import { createInvoiceJournalEntry } from "../accounting/journal";
import { prisma } from "../prisma";
import { round2 } from "../utils";
import { computeInvoiceHash } from "./hash";
import { lastInvoiceHash, nextICV } from "./icv";
import { signInvoiceXml } from "./sign";
import { generateInvoiceQRBase64 } from "./tlv";
import { buildInvoiceXml, type ZATCAInvoiceKind } from "./ubl";

export interface IssueInvoiceLineInput {
  productId?: string | null;
  name: string;
  code?: string | null;
  barcode?: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRate?: number;
}

export interface IssueInvoiceInput {
  tenantId: string;
  branchId: string;
  cashierId?: string | null;
  customerId?: string | null;
  type: ZATCAInvoiceKind;
  paymentMethod: PaymentMethod;
  lines: IssueInvoiceLineInput[];
  notes?: string;
  /** توقيع الملف بمفتاح الشهادة المخزّن للفرع إن وُجد */
  sign?: boolean;
  /** أسعار الأصناف شاملة الضريبة (مثل أسعار البيع بالمحل) — تُحوَّل إلى صافي ZATCA */
  pricesIncludeVat?: boolean;
}

export interface IssueInvoiceResult {
  invoiceId: string;
  invoiceNumber: string;
  icv: number;
  qrBase64: string;
  invoiceHash: string;
  previousHash: string;
  xml: string;
  signedXml: string | null;
}

/** التوقيت الرسمي للسعودية (+03:00) بغض النظر عن توقيت الخادم */
function saudiNow(): { date: string; time: string; iso: string } {
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Riyadh", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).format(now);
  return { date, time, iso: `${date}T${time}+03:00` };
}

/**
 * Creating a ZATCA-compliant invoice end-to-end:
 * ICV → PreviousHash → QR(TLV) → UBL XML → SHA-256 Hash → Signature → DB + Journal + Stock
 */
export async function issueInvoice(input: IssueInvoiceInput): Promise<IssueInvoiceResult> {
  const [tenant, branch, customer] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: input.tenantId } }),
    prisma.branch.findUniqueOrThrow({ where: { id: input.branchId } }),
    input.customerId
      ? prisma.customer.findUnique({ where: { id: input.customerId } })
      : Promise.resolve(null),
  ]);

  const isStandard = input.type.startsWith("STANDARD");
  if (isStandard && !customer?.vatNumber) {
    throw new Error("B2B_INVOICE_REQUIRES_CUSTOMER_VAT");
  }
  if (input.lines.length === 0) throw new Error("INVOICE_HAS_NO_LINES");

  // ---------- حساب المبالغ ----------
  // أسعار ZATCA في الـ UBL يجب أن تكون صافية من الضريبة. إذا كانت المدخلات
  // شاملة (أسعار البيع في المحل) نستخرج الصافي والضريبة من المبلغ الشامل
  // حتى لا يُضاف 15% مرتين ويختلف إجمالي الفاتورة عن ما رآه العميل.
  const mappedLines = input.lines.map((line, index) => {
    const quantity = Number(line.quantity);
    const rawUnitPrice = Number(line.unitPrice);
    const taxRate = Number(line.taxRate ?? tenant.vatRate);
    const discount = Number(line.discountAmount ?? 0);
    const grossInclusive = round2(quantity * rawUnitPrice);
    const grossPayable = round2(grossInclusive - discount);

    const base = input.pricesIncludeVat
      ? round2(grossInclusive / (1 + taxRate))
      : grossInclusive;
    const net = round2(base - discount);
    const tax = input.pricesIncludeVat
      ? round2(grossPayable - net)
      : round2(net * taxRate);
    const unitPrice = input.pricesIncludeVat && quantity > 0
      ? round2(base / quantity)
      : rawUnitPrice;

    return {
      lineNumber: index + 1,
      productId: line.productId ?? null,
      itemName: line.name,
      itemCode: line.code ?? null,
      barcode: line.barcode ?? null,
      quantity,
      unitPrice,
      discountAmount: discount,
      taxRate,
      taxAmount: tax,
      lineTotal: round2(net + tax),
      net,
      base,
    };
  });

  const subtotal = round2(mappedLines.reduce((s, l) => s + l.base, 0));
  const discountAmount = round2(mappedLines.reduce((s, l) => s + l.discountAmount, 0));
  const totalExcludingVat = round2(mappedLines.reduce((s, l) => s + l.net, 0));
  const vatAmount = round2(mappedLines.reduce((s, l) => s + l.taxAmount, 0));
  const totalIncludingVat = round2(totalExcludingVat + vatAmount);

  // ---------- هوية الفاتورة ----------
  const icv = await nextICV(tenant.id, branch.id);
  const previousHash = await lastInvoiceHash(tenant.id, branch.id);
  const now = saudiNow();
  const invoiceNumber = `INV-${now.date.slice(0, 4)}-${String(icv).padStart(5, "0")}`;
  const uuid = crypto.randomUUID();

  // ---------- QR (TLV → Base64) ----------
  const qrBase64 = generateInvoiceQRBase64({
    sellerName: tenant.nameAr ?? tenant.name,
    vatNumber: tenant.vatNumber,
    timestamp: now.iso,
    total: totalIncludingVat,
    vatAmount,
  });

  // ---------- UBL XML ----------
  const xml = buildInvoiceXml({
    invoiceNumber,
    uuid,
    icv,
    issueDate: now.date,
    issueTime: now.time,
    type: input.type,
    currency: tenant.currency,
    note: input.notes,
    seller: {
      name: tenant.nameAr ?? tenant.name,
      vatNumber: tenant.vatNumber,
      crNumber: tenant.crNumber,
      address: tenant.address,
      city: tenant.city,
      region: tenant.region,
      country: tenant.country,
    },
    buyer: customer
      ? {
          name: customer.nameAr ?? customer.name,
          vatNumber: customer.vatNumber,
          crNumber: customer.crNumber,
          address: customer.address ?? "",
          city: customer.city,
          country: customer.country,
        }
      : null,
    lines: mappedLines.map((line) => ({
      name: line.itemName,
      code: line.itemCode,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountAmount: line.discountAmount,
      taxRate: line.taxRate,
      taxAmount: line.taxAmount,
      lineTotal: line.lineTotal,
    })),
    subtotal,
    discountAmount,
    totalExcludingVat,
    vatAmount,
    totalIncludingVat,
    qrBase64,
  });

  const invoiceHash = computeInvoiceHash(xml);

  // ---------- التوقيع الرقمي (اختياري) ----------
  let signedXml: string | null = null;
  let digitalSignature: string | null = null;
  if (input.sign) {
    const certificate = await prisma.zATCACertificate.findFirst({
      where: { tenantId: tenant.id, branchId: branch.id, isActive: true },
      orderBy: { createdAt: "desc" },
    });
    if (!certificate?.privateKey) throw new Error("NO_ACTIVE_ZATCA_CERTIFICATE");
    const signed = signInvoiceXml(xml, certificate.privateKey, {
      certificateBase64: certificate.certificate ?? undefined,
      signingTime: now.iso,
    });
    signedXml = signed.signedXml;
    digitalSignature = signed.signatureValue;
  }

  // ---------- الحفظ + القيد الآلي + حركة المخزون ----------
  const invoice = await prisma.$transaction(async (tx) => {
    const created = await tx.invoice.create({
      data: {
        tenantId: tenant.id,
        branchId: branch.id,
        cashierId: input.cashierId ?? null,
        customerId: customer?.id ?? null,
        uuid,
        icv,
        invoiceNumber,
        type: input.type,
        status: "ISSUED",
        issueDate: new Date(`${now.date}T00:00:00Z`),
        issueTime: new Date(`1970-01-01T${now.time}Z`),
        sellerName: tenant.nameAr ?? tenant.name,
        sellerVatNumber: tenant.vatNumber,
        sellerAddress: tenant.address,
        sellerCrNumber: tenant.crNumber,
        buyerName: customer ? customer.nameAr ?? customer.name : null,
        buyerVatNumber: customer?.vatNumber ?? null,
        buyerAddress: customer?.address ?? null,
        buyerCrNumber: customer?.crNumber ?? null,
        currency: tenant.currency,
        subtotal,
        discountAmount,
        totalExcludingVat,
        vatRate: tenant.vatRate,
        vatAmount,
        totalIncludingVat,
        amountDue: totalIncludingVat,
        qrCode: qrBase64,
        invoiceHash,
        previousHash,
        xmlContent: xml,
        signedXml,
        digitalSignature,
        paymentMethod: input.paymentMethod,
        paidAmount: totalIncludingVat,
        issuedAt: new Date(),
        lines: {
          create: mappedLines.map(({ net: _net, ...line }) => ({
            lineNumber: line.lineNumber,
            productId: line.productId,
            itemName: line.itemName,
            itemCode: line.itemCode,
            barcode: line.barcode,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountAmount: line.discountAmount,
            taxRate: line.taxRate,
            taxAmount: line.taxAmount,
            lineTotal: line.lineTotal,
          })),
        },
        payments: {
          create: [{
            method: input.paymentMethod,
            amount: totalIncludingVat,
          }],
        },
      },
    });

    await createInvoiceJournalEntry(tx, {
      tenantId: tenant.id,
      invoiceId: created.id,
      entryNumber: `JE-${now.date.slice(0, 4)}-${String(icv).padStart(5, "0")}`,
      date: new Date(`${now.date}T00:00:00Z`),
      description: `قيد فاتورة ${invoiceNumber}`,
      paymentMethod: input.paymentMethod,
      netAmount: totalExcludingVat,
      vatAmount,
      total: totalIncludingVat,
    });

    for (const line of mappedLines) {
      if (!line.productId) continue;
      await tx.stock.updateMany({
        where: { tenantId: tenant.id, branchId: branch.id, productId: line.productId },
        data: { quantity: { decrement: line.quantity } },
      });
      await tx.stockMovement.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          productId: line.productId,
          type: "SALE",
          quantity: -line.quantity,
          reference: invoiceNumber,
        },
      });
    }

    return created;
  });

  return {
    invoiceId: invoice.id,
    invoiceNumber,
    icv,
    qrBase64,
    invoiceHash,
    previousHash,
    xml,
    signedXml,
  };
}
