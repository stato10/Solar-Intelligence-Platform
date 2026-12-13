import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

/**
 * AES-256-GCM helpers for vendor API keys at rest.
 *
 * Key material comes from TELEMETRY_ENCRYPTION_KEY, which env validation
 * requires in production (at least 32 characters, distinct from JWT_SECRET).
 * Outside production it falls back to JWT_SECRET so local dev works without
 * extra configuration. There is no hardcoded fallback.
 *
 * Rotation: set the new secret as TELEMETRY_ENCRYPTION_KEY and the old one
 * as TELEMETRY_ENCRYPTION_KEY_PREVIOUS. Decryption tries both; encryption
 * always uses the current key, and credentials are re-encrypted with it the
 * next time they are saved. (Deployments that relied on the old JWT_SECRET
 * fallback set TELEMETRY_ENCRYPTION_KEY_PREVIOUS to their JWT_SECRET.)
 *
 * Ciphertext format: base64(iv):base64(authTag):base64(payload).
 */

function deriveKey(secret: string): Buffer {
  return createHash("sha256").update(secret).digest();
}

function currentKey(): Buffer {
  const secret =
    process.env.TELEMETRY_ENCRYPTION_KEY ||
    (process.env.NODE_ENV !== "production" ? process.env.JWT_SECRET : undefined);
  if (!secret) {
    throw new Error("TELEMETRY_ENCRYPTION_KEY is not configured");
  }
  return deriveKey(secret);
}

function decryptionKeys(): Buffer[] {
  const keys = [currentKey()];
  const previous = process.env.TELEMETRY_ENCRYPTION_KEY_PREVIOUS;
  if (previous) {
    keys.push(deriveKey(previous));
  }
  return keys;
}

export function encryptCredential(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", currentKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptCredential(ciphertext: string): string {
  const [ivB64, tagB64, payloadB64] = ciphertext.split(":");
  if (!ivB64 || !tagB64 || !payloadB64) {
    throw new Error("Malformed encrypted credential");
  }
  for (const key of decryptionKeys()) {
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
      decipher.setAuthTag(Buffer.from(tagB64, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(payloadB64, "base64")),
        decipher.final()
      ]).toString("utf8");
    } catch {
      // Authentication failed with this key; try the next one.
    }
  }
  throw new Error("Could not decrypt credential with the configured keys");
}
