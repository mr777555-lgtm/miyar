/**
 * توليد CSR (PKCS#10) محلياً من بيانات الشركة — بلا مكتبات خارجية أو خدمات مدفوعة.
 *
 * ⚠️ حقول ZATCA الخاصة (certificateTemplateName والمنحنى) ما زالت «غير مؤكدة»
 * حتى تُطابق مع SDK/sandbox الرسمي. لا يُعتبر هذاCSR صالحاً للاعتماد قبل ذلك.
 */

import { createSign, generateKeyPairSync } from "node:crypto";

export type CsrCurve = "secp256k1" | "P-256";
export type ZatcaEnvironment = "sandbox" | "production";

export interface CsrSubjectInput {
  country: string;
  organization: string;
  organizationalUnit: string;
  commonName: string;
  serialNumber?: string | null;
  uid: string;
}

export interface CsrResult {
  csrPem: string;
  privateKeyPem: string;
  publicKeyPem: string;
  subject: Record<string, string>;
  fields: Array<{ key: string; oid: string; value: string }>;
  curve: CsrCurve;
  environment: ZatcaEnvironment;
  certificateTemplateName: string;
  warnings: string[];
}

/** قيم قالب الشهادة — قيمة sandbox وردت في البحث، قيمة production تحتاج تحققاً رسمياً */
const TEMPLATE_NAME: Record<ZatcaEnvironment, string> = {
  sandbox: "TSTZATCA-Code-Signing",
  production: "ZATCA-Code-Signing",
};

const OID = {
  country: "2.5.4.6",
  organization: "2.5.4.10",
  organizationalUnit: "2.5.4.11",
  commonName: "2.5.4.3",
  serialNumber: "2.5.4.5",
  uid: "0.9.2342.19200300.100.1.1",
  extensionRequest: "1.2.840.113549.1.9.14",
  certificateTemplateName: "1.3.6.1.4.1.311.20.2",
  ecdsaWithSha256: "1.2.840.10045.4.3.2",
} as const;

/* ---------- مُرمِّز DER صغير (TLV) ---------- */

function der(tag: number, content: Buffer): Buffer {
  const len = content.length;
  let length: Buffer;
  if (len < 0x80) {
    length = Buffer.from([len]);
  } else {
    const bytes: number[] = [];
    let n = len;
    while (n > 0) {
      bytes.unshift(n & 0xff);
      n = Math.floor(n / 256);
    }
    length = Buffer.from([0x80 | bytes.length, ...bytes]);
  }
  return Buffer.concat([Buffer.from([tag]), length, content]);
}

function encodeOid(dotted: string): Buffer {
  const parts = dotted.split(".").map(Number);
  if (parts.length < 2) throw new Error("CSR_INVALID_OID");
  const body: number[] = [40 * parts[0] + parts[1]];
  for (const part of parts.slice(2)) {
    if (part < 0x80) {
      body.push(part);
    } else {
      let n = part;
      const groups = [n & 0x7f];
      n = Math.floor(n / 128);
      while (n > 0) {
        groups.unshift((n & 0x7f) | 0x80);
        n = Math.floor(n / 128);
      }
      body.push(...groups);
    }
  }
  return der(0x06, Buffer.from(body));
}

function utf8(value: string): Buffer {
  return der(0x0c, Buffer.from(value, "utf8"));
}

function printable(value: string): Buffer {
  // الأرقام والحروف اللاتينية فقط — تُستخدم لـ C وserialNumber وUID
  return der(0x13, Buffer.from(value.replace(/[^\x20-\x7e]/g, ""), "ascii"));
}

function attribute(type: string, value: Buffer): Buffer {
  return der(0x30, Buffer.concat([encodeOid(type), value]));
}

/** اسم X.500 بصيغة RDNSequence — كل حقل في RDN منفصل كما تطلب ZATCA */
function buildName(subject: CsrSubjectInput): { name: Buffer; fields: CsrResult["fields"] } {
  const entries: Array<{ key: string; oid: string; value: Buffer; text: string }> = [
    { key: "C", oid: OID.country, value: printable(subject.country), text: subject.country },
    { key: "O", oid: OID.organization, value: utf8(subject.organization), text: subject.organization },
    { key: "OU", oid: OID.organizationalUnit, value: utf8(subject.organizationalUnit), text: subject.organizationalUnit },
    { key: "CN", oid: OID.commonName, value: utf8(subject.commonName), text: subject.commonName },
  ];
  if (subject.serialNumber) {
    entries.push({
      key: "serialNumber",
      oid: OID.serialNumber,
      value: printable(subject.serialNumber),
      text: subject.serialNumber,
    });
  }
  entries.push({ key: "UID", oid: OID.uid, value: printable(subject.uid), text: subject.uid });

  const rdns = entries.map((entry) => der(0x31, attribute(entry.oid, entry.value)));
  return {
    name: der(0x30, Buffer.concat(rdns)),
    fields: entries.map(({ key, oid, text }) => ({ key, oid, value: text })),
  };
}

function buildExtensionRequest(environment: ZatcaEnvironment): Buffer {
  const templateName = TEMPLATE_NAME[environment];
  const extension = der(
    0x30,
    Buffer.concat([
      encodeOid(OID.certificateTemplateName),
      der(0x04, utf8(templateName)), // extnValue يحتوي DER للقيمة النصية
    ]),
  );
  const extensions = der(0x30, extension);
  const requestAttribute = der(
    0x30,
    Buffer.concat([encodeOid(OID.extensionRequest), der(0x31, extensions)]),
  );
  // [0] IMPLICIT SET OF Attribute
  return der(0xa0, requestAttribute);
}

function toPem(label: string, derBuffer: Buffer): string {
  const base64 = derBuffer.toString("base64").match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN ${label}-----\n${base64}\n-----END ${label}-----\n`;
}

/**
 * ينشئ مفتاحاً خاصاً وCSR موقّعاً محلياً. المفتاح يُعاد للمتصفح ولا يُخزَّن في DB؛
 * من يستخدمه مسؤول عن حفظه المشفّر وفق سياسة ZATCA.
 */
export function generateCompanyCsr(
  subject: CsrSubjectInput,
  options: { curve?: CsrCurve; environment?: ZatcaEnvironment } = {},
): CsrResult {
  const curve = options.curve ?? "secp256k1";
  const environment = options.environment ?? "sandbox";
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: curve === "P-256" ? "prime256v1" : "secp256k1",
  });

  const { name, fields } = buildName(subject);
  const subjectPublicKeyInfo = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const certificationRequestInfo = der(
    0x30,
    Buffer.concat([
      der(0x02, Buffer.from([0])), // version = 0
      name,
      subjectPublicKeyInfo,
      buildExtensionRequest(environment),
    ]),
  );

  const signatureAlgorithm = der(0x30, encodeOid(OID.ecdsaWithSha256));
  const signer = createSign("sha256");
  signer.update(certificationRequestInfo);
  signer.end();
  const signature = signer.sign({ key: privateKey, dsaEncoding: "der" }) as Buffer;
  const signatureBits = der(0x03, Buffer.concat([Buffer.from([0]), signature]));

  const pkcs10 = der(
    0x30,
    Buffer.concat([certificationRequestInfo, signatureAlgorithm, signatureBits]),
  );

  return {
    csrPem: toPem("CERTIFICATE REQUEST", pkcs10),
    privateKeyPem: toPem("EC PRIVATE KEY", privateKey.export({ type: "sec1", format: "der" }) as Buffer),
    publicKeyPem: toPem("PUBLIC KEY", subjectPublicKeyInfo),
    subject: {
      C: subject.country,
      O: subject.organization,
      OU: subject.organizationalUnit,
      CN: subject.commonName,
      ...(subject.serialNumber ? { serialNumber: subject.serialNumber } : {}),
      UID: subject.uid,
    },
    fields,
    curve,
    environment,
    certificateTemplateName: TEMPLATE_NAME[environment],
    warnings: [
      "المنحنى الافتراضي secp256k1 — تعارض P-256 لم يُحسم بعد؛ طابق عيّنات SDK قبل sandbox.",
      environment === "production"
        ? "قيمة certificateTemplateName للإنتاج غير مؤكدة — راجع دليل ZATCA الحالي."
        : "قيمة certificateTemplateName للـ sandbox مأخوذة من البحث وتحتاج تحققاً من SDK.",
      "هذا CSR مطلوب لطلب Compliance CSID؛ لا يُعتبر شهادة، ولا يُرسل إلى أي جهة آلياً.",
    ],
  };
}
