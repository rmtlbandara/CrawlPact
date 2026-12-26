import { bytesToBase64Url, base64UrlToBytes } from "./base64url";
import { getEnv } from "./env";
import { sha256Hex } from "./persist-scan";

/** 256-bit capability token. Only its SHA-256 is stored, so a link cannot be read back. */
export async function newToken(prefix = ""): Promise<{ token: string; hash: string }> {
  const token = prefix + bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  return { token, hash: await sha256Hex(token) };
}

export const hashToken = sha256Hex;

const encoder = new TextEncoder();

async function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(getEnv().SESSION_SIGNING_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

/** A secret for one purpose, derived from the Worker's signing secret. Nothing extra is stored. */
export async function derivedSecret(purpose: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(), encoder.encode(purpose));
  return bytesToBase64Url(new Uint8Array(mac));
}

async function sealingKey(purpose: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    base64UrlToBytes(await derivedSecret(`seal:${purpose}`)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}

export async function seal(purpose: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await sealingKey(purpose),
    encoder.encode(text),
  );
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(box))}`;
}

export async function unseal(purpose: string, sealed: string): Promise<string> {
  const [iv, box] = sealed.split(".");
  const text = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64UrlToBytes(iv ?? "") },
    await sealingKey(purpose),
    base64UrlToBytes(box ?? ""),
  );
  return new TextDecoder().decode(text);
}
