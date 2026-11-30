import type { QuotationSheetData } from "@/components/documents/QuotationSheet";
import { quotationToDocument } from "./document-print";
import { DEFAULT_UI_THEME, type UiTheme } from "./theme";
import { formatDateAr } from "./utils";

type BaseQuotation = Parameters<typeof quotationToDocument>[0];
type QuotationInput = Omit<BaseQuotation, "customer"> & {
  customer: (NonNullable<BaseQuotation["customer"]> & { email?: string | null; city?: string | null }) | null;
  fxSource?: string | null;
  fxEffectiveDate?: Date | string | null;
};
type TenantInput = Parameters<typeof quotationToDocument>[1] & {
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  region?: string | null;
};

/** يبني بيانات قالب عرض السعر الجديد من نفس مصدر المستندات الموحّد. */
export function quotationToSheet(
  quotation: QuotationInput,
  tenant: TenantInput,
  theme: UiTheme = DEFAULT_UI_THEME,
): QuotationSheetData {
  const base = quotationToDocument(quotation, tenant);
  return {
    ...base,
    brand: {
      appName: theme.appName,
      tagline: theme.tagline,
      logoText: theme.logoText,
      logoUrl: theme.logoUrl,
    },
    sellerPhone: tenant.phone ?? null,
    sellerEmail: tenant.email ?? null,
    sellerCity: tenant.city ?? null,
    sellerRegion: tenant.region ?? null,
    buyerEmail: quotation.customer?.email ?? null,
    buyerCity: quotation.customer?.city ?? null,
    fxSource: quotation.fxSource ?? null,
    fxEffectiveDate: quotation.fxEffectiveDate ? formatDateAr(quotation.fxEffectiveDate) : null,
  };
}
