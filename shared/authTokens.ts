export interface AuthConfigEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  AUTH_SESSION_SECRET?: string;
}

export function isGoogleAuthConfigured(env: AuthConfigEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
}

export function getSessionSecret(
  env: Pick<AuthConfigEnv, "AUTH_SESSION_SECRET" | "GOOGLE_CLIENT_SECRET">,
): string | null {
  const explicit = env.AUTH_SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const googleSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (googleSecret) return `ghosted-session-v1:${googleSecret}`;
  return null;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  try {
    const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signToken<T extends object>(payload: T, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  const sig = bytesToBase64Url(new Uint8Array(sigBuffer));
  return `${body}.${sig}`;
}

export async function verifyToken<T extends { exp?: number }>(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): Promise<T | null> {
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const body = token.slice(0, dot);
  const sigPart = token.slice(dot + 1);
  if (!body || !sigPart) return null;

  const sigBytes = base64UrlToBytes(sigPart);
  if (!sigBytes) return null;

  const encoder = new TextEncoder();
  const key = await importHmacKey(secret);
  const valid = await crypto.subtle.verify("HMAC", key, sigBytes, encoder.encode(body));
  if (!valid) return null;

  const payloadBytes = base64UrlToBytes(body);
  if (!payloadBytes) return null;

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as T;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.exp === "number" && nowMs >= parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function formatCookie(
  name: string,
  value: string,
  opts: { maxAge: number; secure: boolean },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(opts.maxAge))}`,
  ];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie(name: string, secure: boolean): string {
  return formatCookie(name, "", { maxAge: 0, secure });
}

export function generateRandomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function computePkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return bytesToBase64Url(new Uint8Array(digest));
}

export function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "https://ghosted.local");
    if (parsed.origin !== "https://ghosted.local") return "/";
    if (parsed.searchParams.has("auth_error")) {
      parsed.searchParams.delete("auth_error");
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/";
  } catch {
    return "/";
  }
}

export function isSecureRequest(request: Request): boolean {
  try {
    const url = new URL(request.url);
    if (url.protocol === "https:") return true;
  } catch {
    // ignore URL parse error
  }
  const forwarded = request.headers.get("X-Forwarded-Proto");
  return forwarded?.split(",")[0]?.trim().toLowerCase() === "https";
}

export function isSameOriginRequest(request: Request): boolean {
  const secFetchSite = request.headers.get("Sec-Fetch-Site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") return false;

  const origin = request.headers.get("Origin")?.trim();
  if (origin) {
    try {
      const reqUrl = new URL(request.url);
      return origin === reqUrl.origin;
    } catch {
      return false;
    }
  }

  const referer = request.headers.get("Referer")?.trim();
  if (referer) {
    try {
      const reqUrl = new URL(request.url);
      const refUrl = new URL(referer);
      return refUrl.origin === reqUrl.origin;
    } catch {
      return false;
    }
  }

  // Non-browser or same-origin callers without Origin/Referer (e.g. curl/tests)
  return secFetchSite !== "cross-site";
}
