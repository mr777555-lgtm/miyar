import type { PaymentMethod, Prisma } from "@prisma/client";
import { createInvoiceJournalEntry } from "../accounting/journal";
import {
  BASE_CURRENCY,
  convertToSar,
  fxDocumentFields,
  isDateKey,
  resolveFixedRate,
  type ResolvedCurrency,
} from "../exchange-rates";
import { HttpError } from "../errors";
import { prisma } from "../prisma";
import { loadStockForSale } from "../stock";
import { requestContext, logTxEvent } from "../security/audit";
import { round2 } from "../utils";
import { calculateInvoiceLineAmounts } from "./amounts";
import { computeInvoiceHash } from "./hash";
import { lastInvoiceHash, nextICV } from "./icv";
import { documentNumber } from "../sequence";
import { openZatcaSecret } from "./secrets";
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

/** سعر مُثبَّت جُمِع على المستند المصدر؛ لا يُعاد حلّه وقت الإصدار حتى لا يتغير بأثر رجعي. */
export interface IssueInvoiceFx {
  currency: string;
  rateToSar: number;
  effectiveDate: string;
  source: string;
  /** إجمالي المستند بعملة العرض؛ إن غاب يُحسب من الأصناف الأصلية */
  documentTotal?: number;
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
  /** أسعار الأصناف شاملة الضريبة (مثل أسعار البيع بالمحل) — تُحوَّل إلى صافي ZATCA */
  pricesIncludeVat?: boolean;
  /** البيع المباشر يحترم الكمية المحجوزة لأوامر البيع؛ فوترة الأمر نفسه تُمرّر false */
  respectReservation?: boolean;
  /** عملة عرض غير SAR مع سعرها المُثبَّت؛ القيد وZATCA يظلان بالريال */
  fx?: IssueInvoiceFx;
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
  documentCurrency?: string;
  documentTotal?: number;
  fxRateToSar?: number;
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
 * ICV → PreviousHash → QR(TLV) → UBL XML → Hash → Signature → DB + Journal + Stock
 * كل الخطوات في معاملة واحدة لمنع فجوات السلسلة وتكرار الفواتير عند التزامن.
 */
export async function issueInvoice(
  input: IssueInvoiceInput,
  tx?: Prisma.TransactionClient,
): Promise<IssueInvoiceResult> {
  if (tx) return issueInvoiceTx(input, tx);
  return prisma.$transaction((client) => issueInvoiceTx(input, client));
}

async function issueInvoiceTx(
  input: IssueInvoiceInput,
  tx: Prisma.TransactionClient,
): Promise<IssueInvoiceResult> {
  const [tenant, branch, customer] = await Promise.all([
    tx.tenant.findUniqueOrThrow({ where: { id: input.tenantId } }),
    tx.branch.findFirstOrThrow({ where: { id: input.branchId, tenantId: input.tenantId } }),
    input.customerId
      ? tx.customer.findFirst({ where: { id: input.customerId, tenantId: input.tenantId } })
      : Promise.resolve(null),
  ]);

  const isStandard = input.type.startsWith("STANDARD");
  if (isStandard && !customer?.vatNumber) throw new Error("B2B_INVOICE_REQUIRES_CUSTOMER_VAT");
  if (input.lines.length === 0) throw new Error("INVOICE_HAS_NO_LINES");

  const auditCtx = await requestContext();

  // كل صنف يجب أن يعود إلى هذه المؤسسة
  const productIds = [...new Set(input.lines.map((l) => l.productId).filter((v): v is string => Boolean(v)))];
  if (productIds.length) {
    const owned = await tx.product.count({ where: { tenantId: input.tenantId, id: { in: productIds } } });
    if (owned !== productIds.length) throw new Error("INVALID_REFERENCE");
  }

  // ---------- عملة العرض مقابل عملة ZATCA ----------
  // كل ما يدخل QR/UBL/القيد بعد هذه النقطة بالريال. العملة الأخرى تُحفظ للعرض فقط.
  let fx: ResolvedCurrency | null = null;
  let documentTotal: number | undefined;
  if (input.fx) {
    const date = input.fx.effectiveDate;
    if (!isDateKey(date)) throw new HttpError(422, "تاريخ السعر غير صالح", "EXCHANGE_RATE_DATE_INVALID");
    fx = resolveFixedRate(
      [{
        currency: input.fx.currency,
        rateToSar: input.fx.rateToSar,
        effectiveDate: date,
        source: input.fx.source,
      }],
      input.fx.currency,
      date,
    );
    if (!fx.isForeign) fx = null;
    if (input.fx.documentTotal !== undefined) {
      if (!Number.isFinite(input.fx.documentTotal) || input.fx.documentTotal < 0) {
        throw new HttpError(422, "إجمالي المستند غير صالح", "FX_AMOUNT_INVALID");
      }
      documentTotal = round2(input.fx.documentTotal);
    }
  }

  // ---------- حساب المبالغ ----------
  const originalLines = input.lines.map((line) =>
    calculateInvoiceLineAmounts({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      taxRate: Number(line.taxRate ?? tenant.vatRate),
      discountAmount: line.discountAmount,
      pricesIncludeVat: Boolean(input.pricesIncludeVat),
    }),
  );
  const totalInDocumentCurrency = documentTotal ?? round2(originalLines.reduce((sum, line) => sum + line.lineTotal, 0));

  const mappedLines = input.lines.map((line, index) => {
    const amounts = calculateInvoiceLineAmounts({
      quantity: line.quantity,
      unitPrice: fx ? convertToSar(Number(line.unitPrice), fx.rateToSar) : line.unitPrice,
      taxRate: Number(line.taxRate ?? tenant.vatRate),
      discountAmount: fx ? convertToSar(Number(line.discountAmount ?? 0), fx.rateToSar) : line.discountAmount,
      pricesIncludeVat: Boolean(input.pricesIncludeVat),
    });
    return {
      lineNumber: index + 1,
      productId: line.productId ?? null,
      itemName: line.name,
      itemCode: line.code ?? null,
      barcode: line.barcode ?? null,
      ...amounts,
    };
  });

  // فحص الرصيد داخل المعاملة وقبل أي خصم: لا فاتورة برصيد سالب ولا حركة مخزون وهمية.
  const stockRows = await loadStockForSale(
    tx,
    tenant.id,
    branch.id,
    mappedLines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
    input.respectReservation === true,
  );

  const subtotal = round2(mappedLines.reduce((s, l) => s + l.base, 0));
  const discountAmount = round2(mappedLines.reduce((s, l) => s + l.discountAmount, 0));
  const totalExcludingVat = round2(mappedLines.reduce((s, l) => s + l.net, 0));
  const vatAmount = round2(mappedLines.reduce((s, l) => s + l.taxAmount, 0));
  const totalIncludingVat = round2(totalExcludingVat + vatAmount);

  // ---------- هوية الفاتورة (داخل المعاملة) ----------
  const icv = await nextICV(tx, tenant.id, branch.id);
  const previousHash = await lastInvoiceHash(tx, tenant.id, branch.id);
  const now = saudiNow();
  // رقم الفاتورة تسلسلي على مستوى الشركة، لا مشتق من ICV الخاص بالفرع
  const invoiceNumber = await documentNumber(tx, tenant.id, "invoice", now.date.slice(0, 4));
  const uuid = crypto.randomUUID();

  const qrBase64 = generateInvoiceQRBase64({
    sellerName: tenant.nameAr ?? tenant.name,
    vatNumber: tenant.vatNumber,
    timestamp: now.iso,
    total: totalIncludingVat,
    vatAmount,
  });

  const xml = buildInvoiceXml({
    invoiceNumber,
    uuid,
    icv,
    issueDate: now.date,
    issueTime: now.time,
    type: input.type,
    // B2B (STANDARD) يُرسل لمسار التخليص؛ B2C (SIMPLIFIED) للإبلاغ. يُشتق من النوع لا من العميل.
    profile: input.type === "STANDARD" ? "clearing:1.0" : "reporting:1.0",
    // ZATCA/UBL يظلان بالريال حتى لو كانت عملة عرض المستند أخرى
    currency: BASE_CURRENCY,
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

  // ---------- التوقيع الرقمي ----------
  // القرار هنا على الخادم فقط؛ العميل لا يملك تبديله. في الإنتاج يُلزم بـ ZATCA_REQUIRE_SIGNING.
  let signedXml: string | null = null;
  let digitalSignature: string | null = null;
  const certificate = await tx.zATCACertificate.findFirst({
    where: { tenantId: tenant.id, branchId: branch.id, isActive: true },
    orderBy: { createdAt: "desc" },
  });
  const privateKey = openZatcaSecret(certificate?.privateKey);
  const certificateToken = openZatcaSecret(certificate?.token);
  const usable =
    Boolean(privateKey && certificate?.certificate && certificateToken) &&
    (!certificate?.expiresAt || certificate.expiresAt > new Date());

  if (process.env.ZATCA_REQUIRE_SIGNING === "true" && !usable) {
    throw new Error("NO_USABLE_ZATCA_CERTIFICATE");
  }
  if (usable && certificate && privateKey) {
    const signed = signInvoiceXml(xml, privateKey, {
      certificateBase64: certificate.certificate ?? undefined,
      signingTime: now.iso,
    });
    signedXml = signed.signedXml;
    digitalSignature = signed.signatureValue;
  }

  // ---------- الحفظ + القيد الآلي + حركة المخزون ----------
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
      currency: BASE_CURRENCY,
      ...(fx ? fxDocumentFields(fx, totalInDocumentCurrency) : {}),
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
        create: [{ method: input.paymentMethod, amount: totalIncludingVat }],
      },
    },
  });

  const journal = await createInvoiceJournalEntry(tx, {
    tenantId: tenant.id,
    invoiceId: created.id,
    entryNumber: await documentNumber(tx, tenant.id, "journal", now.date.slice(0, 4)),
    date: new Date(`${now.date}T00:00:00Z`),
    description: `قيد فاتورة ${invoiceNumber}`,
    paymentMethod: input.paymentMethod,
    netAmount: totalExcludingVat,
    vatAmount,
    total: totalIncludingVat,
  });
  await logTxEvent(tx, {
    ...auditCtx,
    type: "JOURNAL_POSTED",
    severity: "info",
    tenantId: tenant.id,
    detail: `قيد ${journal.entryNumber} للفاتورة ${invoiceNumber}`,
    source: "accounting",
  });

  // خريطة واحدة بدل find لكل سطر، وتجميع الكميات قبل الكتابة (لا N+1 ولا حركات مكررة).
  const stockByProduct = new Map(stockRows.map((row) => [row.productId, row]));
  const saleQuantities = new Map<string, number>();
  for (const line of mappedLines) {
    if (!line.productId || !stockByProduct.has(line.productId)) continue; // صنف غير متتبَّع مخزنياً
    saleQuantities.set(line.productId, (saleQuantities.get(line.productId) ?? 0) + line.quantity);
  }
  for (const [productId, quantity] of saleQuantities) {
    const stock = stockByProduct.get(productId)!;
    await tx.stock.update({
      where: { id: stock.id },
      data: { quantity: { decrement: quantity } },
    });
  }
  if (saleQuantities.size) {
    await tx.stockMovement.createMany({
      data: [...saleQuantities].map(([productId, quantity]) => ({
        tenantId: tenant.id,
        branchId: branch.id,
        productId,
        type: "SALE",
        quantity: -quantity,
        reference: invoiceNumber,
      })),
    });
  }

  await logTxEvent(tx, {
    ...auditCtx,
    type: "INVOICE_ISSUED",
    severity: signedXml ? "info" : "warning",
    tenantId: tenant.id,
    detail: `${invoiceNumber} | ICV ${icv} | ${signedXml ? "signed" : "unsigned"}`,
    source: "invoicing",
  });

  return {
    invoiceId: created.id,
    invoiceNumber,
    icv,
    qrBase64,
    invoiceHash,
    previousHash,
    xml,
    signedXml,
    ...(fx
      ? {
          documentCurrency: fx.currency,
          documentTotal: totalInDocumentCurrency,
          fxRateToSar: fx.rateToSar,
        }
      : {}),
  };
}
