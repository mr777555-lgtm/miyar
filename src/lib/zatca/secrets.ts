/**
 * حماية أسرار ZATCA المخزّنة في PostgreSQL.
 *
 * تُخزَّن القيم الحساسة (secret / privateKey / token) على شكل
 * AES-256-GCM: enc:v1:<iv>.<tag>.<ciphertext>
 * المفتاح لا يُخزَّن في قاعدة البيانات، بل في متغير بيئة محلي.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const PREFIX = "enc:v1:";

function encryptionKey(): Buffer {
  const raw = process.env.ZATCA_SECRET_ENCRYPTION_KEY;
  if (!raw) {
    if (process.env.ZATCA_REQUIRE_ENCRYPTED_SECRETS === "true") {
      throw new Error("ZATCA_SECRET_ENCRYPTION_KEY is required");
    }
    return Buffer.alloc(0);
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("ZATCA_SECRET_ENCRYPTION_KEY must be 32 random bytes encoded as base64");
  }
  return key;
}

function mustEncrypt(): boolean {
  return process.env.ZATCA_REQUIRE_ENCRYPTED_SECRETS === "true";
}

/** تشفير قيمة قبل حفظها. القيم المشفّرة تُعاد كما هي لتجنّب التشفير المزدوج. */
export function sealZatcaSecret(value?: string | null): string | null {
  if (!value) return null;
  if (value.startsWith(PREFIX)) return value;
  const key = encryptionKey();
  if (!key.length) {
    if (mustEncrypt()) throw new Error("ZATCA_SECRET_ENCRYPTION_KEY is required");
    return value;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `${PREFIX}${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${encrypted.toString("base64")}`;
}

/** فك تشفير قيمة عند استخدامها. يدعم القراءة المؤقتة للقيم القديمة غير المشفّرة. */
export function openZatcaSecret(value?: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith(PREFIX)) {
    if (mustEncrypt()) throw new Error("ZATCA_SECRET_NOT_ENCRYPTED");
    return value;
  }
  const key = encryptionKey();
  if (!key.length) throw new Error("ZATCA_SECRET_ENCRYPTION_KEY is required");
  const payload = value.slice(PREFIX.length).split(".");
  if (payload.length !== 3) throw new Error("ZATCA_SECRET_MALFORMED");
  const [iv, tag, ciphertext] = payload.map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
