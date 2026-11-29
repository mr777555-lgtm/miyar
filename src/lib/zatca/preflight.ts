export type CheckStatus = "pass" | "warn" | "fail";

export interface ReadinessCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface SellerForCheck {
  vatNumber: string;
  crNumber: string | null;
  address: string;
  city: string | null;
  region: string | null;
  country: string;
}

export interface CertificateForCheck {
  isActive: boolean;
  expiresAt: Date | null;
  csid: string | null;
  /** علم فقط: لا يمرّ نص المفتاح الخاص عبر مسارات القراءة/الفحص. */
  hasPrivateKey: boolean;
  environment: string;
}

export interface ChainInvoice {
  icv: number;
  invoiceHash: string | null;
  previousHash: string | null;
}

/** فحص بيانات البائع — العناوين الناقصة هي سبب متكرر لرفض فواتير ZATCA */
export function sellerChecks(seller: SellerForCheck): ReadinessCheck[] {
  const vatOk = /^\d{15}$/.test(seller.vatNumber);
  const addressOk = seller.address.trim().length >= 10;

  return [
    {
      id: "vat",
      label: "الرقم الضريبي (15 رقمًا)",
      status: vatOk ? "pass" : "fail",
      detail: vatOk ? seller.vatNumber : "الرقم الضريبي غير صالح — سيُرفض الاستيراد لدى ZATCA",
    },
    {
      id: "address",
      label: "عنوان البائع في UBL",
      status: addressOk ? "pass" : "fail",
      detail: addressOk ? seller.address : "العنوان ناقص؛ ZATCA ترفض العناوين غير المكتملة أو غير المطابقة للسجل الرسمي",
    },
    {
      id: "cr",
      label: "السجل التجاري (CR)",
      status: seller.crNumber ? "pass" : "warn",
      detail: seller.crNumber ?? "مطلوب للفواتير القياسية B2B",
    },
    {
      id: "location",
      label: "المدينة والمنطقة والدولة",
      status: seller.city && seller.region && seller.country === "SA" ? "pass" : "warn",
      detail: [seller.city, seller.region, seller.country].filter(Boolean).join("، ") || "غير محدد",
    },
  ];
}

/** فحص شهادة الجهاز (CSID) — انتهاء الصلاحية سبب شائع لرفض التخليص */
export function certificateChecks(
  certificate: CertificateForCheck | null,
  environment: string,
  now = new Date(),
): ReadinessCheck[] {
  if (!certificate) {
    return [
      { id: "csid", label: "شهادة الجهاز (CSID)", status: "warn", detail: "لا توجد شهادة — أكمل onboarding في الإعدادات" },
      { id: "expiry", label: "صلاحية الشهادة", status: "warn", detail: "غير متاحة" },
      { id: "signing", label: "مفتاح التوقيع", status: "warn", detail: "غير متاح" },
    ];
  }

  const days = certificate.expiresAt
    ? Math.ceil((certificate.expiresAt.getTime() - now.getTime()) / 86_400_000)
    : null;

  let expiry: ReadinessCheck;
  if (days === null) {
    expiry = { id: "expiry", label: "صلاحية الشهادة", status: "warn", detail: "تاريخ الانتهاء غير مسجّل" };
  } else if (days <= 0) {
    expiry = { id: "expiry", label: "صلاحية الشهادة", status: "fail", detail: "منتهية —يجب تجديد CSID قبل الإصدار" };
  } else if (days <= 30) {
    expiry = { id: "expiry", label: "صلاحية الشهادة", status: "warn", detail: `تنتهي خلال ${days} يومًا — جدّدها الآن` };
  } else {
    expiry = { id: "expiry", label: "صلاحية الشهادة", status: "pass", detail: `صالحة لمدة ${days} يومًا` };
  }

  return [
    {
      id: "csid",
      label: "شهادة الجهاز (CSID)",
      status: certificate.isActive && certificate.csid ? "pass" : "warn",
      detail: certificate.isActive ? "مفعّلة" : "غير مفعّلة",
    },
    expiry,
    {
      id: "signing",
      label: "مفتاح التوقيع الرقمي",
      status: certificate.hasPrivateKey ? "pass" : "warn",
      detail: certificate.hasPrivateKey
        ? "متاح للتوقيع — مخزّن مشفّرًا في قاعدة البيانات"
        : "غير متاح — لن يمكن توقيع XML",
    },
    {
      id: "env",
      label: "البيئة",
      status: certificate.environment === environment ? "pass" : "warn",
      detail: `${certificate.environment} مقابل ${environment}`,
    },
  ];
}

/**
 * التحقق من تسلسل ICV وربط التجزئة (PIH) — يكشف أي فجوة أو تلاعب.
 * عند فحص نافذة أخيرة فقط لا يُشترط أن تبدأ من تجزئة التأسيس؛ يُفحص الربط داخلها فقط.
 */
export function chainChecks(
  invoices: ChainInvoice[],
  firstHash: string,
  startsAtGenesis = true,
): ReadinessCheck[] {
  if (invoices.length === 0) {
    return [{ id: "chain", label: "سلسلة التجزئة (PIH)", status: "pass", detail: "لا توجد فواتير بعد — السلسلة تبدأ من الصفر" }];
  }

  let gaps = 0;
  let broken = 0;
  for (let i = 0; i < invoices.length; i += 1) {
    // في النافذة المقطوعة لا نعرف السابق الحقيقي لأول سطر؛ نتحقق من الروابط اللاحقة فقط.
    if (i > 0 && invoices[i].icv !== invoices[i - 1].icv + 1) gaps += 1;
    if (i === 0 && !startsAtGenesis) continue;
    const expectedPrev = i === 0 ? firstHash : invoices[i - 1].invoiceHash;
    if (!invoices[i].invoiceHash || invoices[i].previousHash !== expectedPrev) broken += 1;
  }

  return [
    {
      id: "sequence",
      label: "تسلسل ICV",
      status: gaps === 0 ? "pass" : "fail",
      detail: gaps === 0 ? `${invoices.length} فاتورة بلا فجوات` : `${gaps} فجوة في الترقيم — راجع فواتير الحذف`,
    },
    {
      id: "chain",
      label: "سلسلة التجزئة (PIH)",
      status: broken === 0 ? "pass" : "fail",
      detail: broken === 0 ? "كل فاتورة تشير إلى السابقة بشكل صحيح" : `${broken} فاتورة مقطوعة السلسلة`,
    },
  ];
}
