/**
 * مُولّد ملف الفاتورة بمعيار UBL 2.1 بصيغة ZATCA.
 * XML الناتج قبل التوقيع يُخزَّن في Invoice.xmlContent ويُحسب عليه الـ hash.
 */

export type ZATCAInvoiceKind =
  | "SIMPLIFIED"
  | "STANDARD"
  | "SIMPLIFIED_CREDIT_NOTE"
  | "STANDARD_CREDIT_NOTE"
  | "SIMPLIFIED_DEBIT_NOTE"
  | "STANDARD_DEBIT_NOTE";

export interface UBLParty {
  name: string;
  vatNumber?: string | null;
  crNumber?: string | null;
  address: string;
  city?: string | null;
  region?: string | null;
  country?: string | null;
}

export interface UBLLine {
  name: string;
  code?: string | null;
  quantity: number | string;
  unitPrice: number | string;
  discountAmount?: number | string;
  taxRate: number | string;
  taxAmount: number | string;
  lineTotal: number | string;
}

export interface UBLInvoiceInput {
  invoiceNumber: string;
  uuid: string;
  icv: number;
  issueDate: string; // YYYY-MM-DD
  issueTime: string; // HH:mm:ss
  type: ZATCAInvoiceKind;
  /** reporting:1.0 للإبلاغ، clearing:1.0 للتخليص */
  profile?: "reporting:1.0" | "clearing:1.0";
  currency?: string;
  note?: string;
  seller: UBLParty;
  buyer?: UBLParty | null;
  lines: UBLLine[];
  subtotal: number | string;
  discountAmount?: number | string;
  totalExcludingVat: number | string;
  vatAmount: number | string;
  totalIncludingVat: number | string;
  /** تلميح Base64 الناتج من TLV */
  qrBase64: string;
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function num(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return (Number.isFinite(n) ? n : 0).toFixed(2);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function percent(value: number): string {
  const n = Number.isFinite(value) ? round2(value * 100) : 0;
  return String(n);
}

function typeInfo(type: ZATCAInvoiceKind): { code: string; name: string } {
  switch (type) {
    case "STANDARD":
      return { code: "391", name: "010" };
    case "SIMPLIFIED":
      return { code: "389", name: "020" };
    case "STANDARD_CREDIT_NOTE":
      return { code: "381", name: "011" };
    case "SIMPLIFIED_CREDIT_NOTE":
      return { code: "381", name: "021" };
    case "STANDARD_DEBIT_NOTE":
      return { code: "383", name: "012" };
    case "SIMPLIFIED_DEBIT_NOTE":
      return { code: "383", name: "022" };
  }
}

function partyBlock(prefix: "AccountingSupplierParty" | "AccountingCustomerParty", party?: UBLParty | null): string {
  if (!party) return `<cac:${prefix}/>`;

  const ids: string[] = [];
  if (party.vatNumber) {
    ids.push(`<cac:PartyIdentification><cbc:ID schemeID="VAT">${esc(party.vatNumber)}</cbc:ID></cac:PartyIdentification>`);
  }
  if (party.crNumber) {
    ids.push(`<cac:PartyIdentification><cbc:ID schemeID="CRN">${esc(party.crNumber)}</cbc:ID></cac:PartyIdentification>`);
  }

  return `
    <cac:${prefix}>
      <cac:Party>
        ${ids.join("\n        ")}
        <cac:PostalAddress>
          <cbc:StreetName>${esc(party.address)}</cbc:StreetName>
          <cbc:CityName>${esc(party.city ?? "")}</cbc:CityName>
          <cbc:CountrySubentity>${esc(party.region ?? "")}</cbc:CountrySubentity>
          <cac:Country><cbc:IdentificationCode>${esc(party.country ?? "SA")}</cbc:IdentificationCode></cac:Country>
        </cac:PostalAddress>
        <cac:PartyLegalEntity>
          <cbc:RegistrationName>${esc(party.name)}</cbc:RegistrationName>
          ${party.crNumber ? `<cbc:CompanyID schemeID="CRN">${esc(party.crNumber)}</cbc:CompanyID>` : ""}
        </cac:PartyLegalEntity>
      </cac:Party>
    </cac:${prefix}>`;
}

function lineBlock(line: UBLLine, index: number): string {
  const qty = Number(line.quantity ?? 0);
  const price = Number(line.unitPrice ?? 0);
  const taxRate = Number(line.taxRate ?? 0.15);
  return `
      <cac:InvoiceLine>
        <cbc:ID>${index + 1}</cbc:ID>
        <cbc:InvoicedQuantity unitCode="EA">${qty}</cbc:InvoicedQuantity>
        <cbc:LineExtensionAmount currencyID="SAR">${num(Number(line.lineTotal ?? qty * price) - Number(line.taxAmount ?? 0))}</cbc:LineExtensionAmount>
        <cac:Item>
          <cbc:Name>${esc(line.name)}</cbc:Name>
          ${line.code ? `<cac:StandardItemIdentification><cbc:ID schemeID="0160">${esc(line.code)}</cbc:ID></cac:StandardItemIdentification>` : ""}
          <cac:ClassifiedTaxCategory>
            <cbc:ID>${taxRate === 0 ? "Z" : "S"}</cbc:ID>
            <cbc:Percent>${percent(taxRate)}</cbc:Percent>
            <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
          </cac:ClassifiedTaxCategory>
        </cac:Item>
        <cac:Price><cbc:PriceAmount currencyID="SAR">${num(price)}</cbc:PriceAmount></cac:Price>
      </cac:InvoiceLine>`;
}

/** تجميع TaxSubtotal حسب نسبة الضريبة — ZATCA ترفض subgroup واحدًا لعدة نسب */
function taxSubtotalBlocks(input: UBLInvoiceInput, currency: string): string {
  const groups = new Map<string, { rate: number; taxable: number; tax: number }>();
  for (const line of input.lines) {
    const rate = Number(line.taxRate ?? 0.15);
    const key = (Number.isFinite(rate) ? rate : 0.15).toFixed(4);
    const taxable = Number(line.lineTotal ?? 0) - Number(line.taxAmount ?? 0);
    const tax = Number(line.taxAmount ?? 0);
    const group = groups.get(key) ?? { rate: Number(key), taxable: 0, tax: 0 };
    group.taxable = round2(group.taxable + (Number.isFinite(taxable) ? taxable : 0));
    group.tax = round2(group.tax + (Number.isFinite(tax) ? tax : 0));
    groups.set(key, group);
  }
  if (groups.size === 0) {
    groups.set("0.1500", { rate: 0.15, taxable: 0, tax: 0 });
  }

  return [...groups.values()]
    .map((group) => `
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="${currency}">${num(group.taxable)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="${currency}">${num(group.tax)}</cbc:TaxAmount>
        <cac:TaxCategory>
          <cbc:ID>${group.rate === 0 ? "Z" : "S"}</cbc:ID>
          <cbc:Percent>${percent(group.rate)}</cbc:Percent>
          <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>`)
    .join("\n");
}

export function buildInvoiceXml(input: UBLInvoiceInput): string {
  const type = typeInfo(input.type);
  const currency = input.currency ?? "SAR";
  const profile = input.profile ?? "reporting:1.0";

  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ProfileID>${esc(profile)}</cbc:ProfileID>
  <cbc:ID>${esc(input.invoiceNumber)}</cbc:ID>
  <cbc:UUID>${esc(input.uuid)}</cbc:UUID>
  <cbc:IssueDate>${esc(input.issueDate)}</cbc:IssueDate>
  <cbc:IssueTime>${esc(input.issueTime)}</cbc:IssueTime>
  <cbc:InvoiceTypeCode name="${type.name}" listID="UNCL1001">${type.code}</cbc:InvoiceTypeCode>
  <cbc:Note>${esc(input.note ?? "")}</cbc:Note>
  <cbc:DocumentCurrencyCode>${esc(currency)}</cbc:DocumentCurrencyCode>

  <cac:AdditionalDocumentReference>
    <cbc:ID>ICV</cbc:ID>
    <cbc:DocumentDescription>${input.icv}</cbc:DocumentDescription>
  </cac:AdditionalDocumentReference>
  <cac:AdditionalDocumentReference>
    <cbc:ID>QR</cbc:ID>
    <cac:Attachment>
      <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${esc(input.qrBase64)}</cbc:EmbeddedDocumentBinaryObject>
    </cac:Attachment>
  </cac:AdditionalDocumentReference>

  <cac:Signature>
    <cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID>
    <cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod>
  </cac:Signature>

  ${partyBlock("AccountingSupplierParty", input.seller)}
  ${partyBlock("AccountingCustomerParty", input.buyer)}

  ${Number(input.discountAmount ?? 0) > 0 ? `
  <cac:AllowanceCharge>
    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
    <cbc:AllowanceChargeReason>خصم</cbc:AllowanceChargeReason>
    <cbc:Amount currencyID="${currency}">${num(input.discountAmount ?? 0)}</cbc:Amount>
  </cac:AllowanceCharge>` : ""}

  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${currency}">${num(input.vatAmount)}</cbc:TaxAmount>
    ${taxSubtotalBlocks(input, currency)}
  </cac:TaxTotal>

  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${currency}">${num(input.subtotal)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${currency}">${num(input.totalExcludingVat)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${currency}">${num(input.totalIncludingVat)}</cbc:TaxInclusiveAmount>
    <cbc:AllowanceTotalAmount currencyID="${currency}">${num(input.discountAmount ?? 0)}</cbc:AllowanceTotalAmount>
    <cbc:PayableAmount currencyID="${currency}">${num(input.totalIncludingVat)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>

  ${input.lines.map(lineBlock).join("\n")}
</Invoice>`;
}
