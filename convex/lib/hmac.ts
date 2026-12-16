/**
 * HMAC-SHA256 request signing shared by both directions (Convex <-> n8n).
 *
 *   X-LendLoop-Timestamp: <unix seconds>
 *   X-LendLoop-Signature: v1=<hex(HMAC_SHA256(secret, `${timestamp}.${path}.${rawBody}`))>
 *
 * - The timestamp limits replay: requests outside a 5-minute window are rejected.
 * - The path (e.g. "/n8n/automation-events") ties a signature to one endpoint,
 *   so a captured request can't be re-sent to a different endpoint.
 * - The exact raw body means the content can't be altered.
 * Uses Web Crypto, which the default Convex runtime provides.
 */

export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const MAX_SKEW_SECONDS = 300;

const encoder = new TextEncoder();
// Strict formats: anything else is rejected before any crypto runs.
const TIMESTAMP_FORMAT = /^\d{1,12}$/;
const SIGNATURE_FORMAT = /^v1=([0-9a-f]{64})$/;

const signedString = (timestamp: string, path: string, rawBody: string) =>
  encoder.encode(`${timestamp}.${path}.${rawBody}`);

async function importKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Expects exactly 64 lowercase hex characters (checked by SIGNATURE_FORMAT). */
function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function sign(
  secret: string,
  timestamp: string,
  path: string,
  rawBody: string,
): Promise<string> {
  const key = await importKey(secret, "sign");
  const mac = await crypto.subtle.sign("HMAC", key, signedString(timestamp, path, rawBody));
  return `v1=${toHex(mac)}`;
}

export type VerifyResult =
  | { ok: true }
  // "missing" covers absent or malformed headers.
  | { ok: false; reason: "missing" | "stale" | "mismatch" };

export async function verify(
  secret: string,
  timestamp: string | null,
  signatureHeader: string | null,
  path: string,
  rawBody: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<VerifyResult> {
  const sig = SIGNATURE_FORMAT.exec(signatureHeader ?? "");
  if (!timestamp || !TIMESTAMP_FORMAT.test(timestamp) || !sig) {
    return { ok: false, reason: "missing" };
  }
  if (Math.abs(nowSeconds - Number(timestamp)) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: "stale" };
  }
  // crypto.subtle.verify compares in constant time (no timing side channel).
  const key = await importKey(secret, "verify");
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    fromHex(sig[1]),
    signedString(timestamp, path, rawBody),
  );
  return valid ? { ok: true } : { ok: false, reason: "mismatch" };
}
