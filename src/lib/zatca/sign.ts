import { createSign } from "node:crypto";
import { canonicalizeXml, sha256Base64 } from "./hash";

export interface SignResult {
  /** كتلة ds:Signature الجاهزة لإدراجها داخل XML */
  signatureXml: string;
  /** الملف الموقّع بعد إدراج الكتلة */
  signedXml: string;
  signatureValue: string;
  digest: string;
}

/**
 * توقيع رقمي بصيغة XMLDSig (RSA-SHA256) على XML المُوحّد.
 *
 * تنبيه مهم: متطلبات ZATCA الإنتاجية هي ملف XAdES-BES كامل مع شهادة CSID.
 * هذه الدالة تُوفّر توقيعًا مشفّرًا صحيحًا كأساس، ويجب استبدال كتلة التوقيع
 * بكتلة XAdES معتمدة (أو استخدام ZATCA SDK) قبل طلب التخليص في بيئة الإنتاج.
 */
export function signInvoiceXml(
  xml: string,
  privateKeyPem: string,
  options: { certificateBase64?: string; signingTime?: string } = {}
): SignResult {
  const canonical = canonicalizeXml(xml);
  const digest = sha256Base64(canonical);

  const signer = createSign("RSA-SHA256");
  signer.update(canonical, "utf8");
  const signatureValue = signer.sign(privateKeyPem, "base64");

  const certBlock = options.certificateBase64
    ? `<ds:X509Data><ds:X509Certificate>${options.certificateBase64}</ds:X509Certificate></ds:X509Data>`
    : "";

  const signatureXml = `<ext:UBLExtension>
    <ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI>
    <ext:ExtensionContent>
      <sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2">
        <sig:SignatureInformation>
          <cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>
          <sig:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sig:ReferencedSignatureID>
          <ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Id="signature">
            <ds:SignedInfo>
              <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
              <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>
              <ds:Reference URI="">
                <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
                <ds:DigestValue>${digest}</ds:DigestValue>
              </ds:Reference>
            </ds:SignedInfo>
            <ds:SignatureValue>${signatureValue}</ds:SignatureValue>
            <ds:KeyInfo>${certBlock}</ds:KeyInfo>
          </ds:Signature>
        </sig:SignatureInformation>
      </sig:UBLDocumentSignatures>
    </ext:ExtensionContent>
  </ext:UBLExtension>`;

  const signedXml = xml.includes("</Invoice>")
    ? xml.replace(
        "</Invoice>",
        `  <ext:UBLExtensions>\n${signatureXml}\n  </ext:UBLExtensions>\n</Invoice>`
      )
    : xml;

  return { signatureXml, signedXml, signatureValue, digest };
}
