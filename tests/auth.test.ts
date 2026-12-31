import { describe, expect, it } from "vitest";
import {
  clearCookie,
  computePkceChallenge,
  formatCookie,
  getSessionSecret,
  isGoogleAuthConfigured,
  isSameOriginRequest,
  isSecureRequest,
  parseCookies,
  sanitizeReturnTo,
  signToken,
  verifyToken,
} from "../shared/authTokens";

describe("Worker Google auth utilities", () => {
  const secret = "test-signing-secret-123";

  it("signs and verifies HMAC tokens including Unicode payloads", async () => {
    const payload = { uid: "google:42", name: "Renée 👻", exp: Date.now() + 60_000 };
    const token = await signToken(payload, secret);
    const verified = await verifyToken<typeof payload>(token, secret);
    expect(verified).toEqual(payload);
  });

  it("rejects tampered, wrong-secret, or expired tokens", async () => {
    const payload = { uid: "google:42", exp: 1_000_000 };
    const token = await signToken(payload, secret);

    // Expired
    expect(await verifyToken(token, secret, 1_000_000)).toBeNull();
    // Wrong secret
    expect(await verifyToken(token, "other-secret", 500_000)).toBeNull();
    // Tampered payload
    const [, sig] = token.split(".");
    const forgedBody = btoa(JSON.stringify({ uid: "google:admin", exp: 9_999_999 }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    expect(await verifyToken(`${forgedBody}.${sig}`, secret, 500_000)).toBeNull();
  });

  it("parses and formats HttpOnly cookies cleanly", () => {
    const header = formatCookie("ghosted_session", "abc.def", { maxAge: 3600, secure: true });
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Secure");
    expect(header).toContain("Max-Age=3600");

    const cleared = clearCookie("ghosted_session", false);
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).not.toContain("Secure");

    const parsed = parseCookies("foo=bar; ghosted_session=abc.def; theme=dark");
    expect(parsed.ghosted_session).toBe("abc.def");
    expect(parsed.theme).toBe("dark");
  });

  it("sanitizes returnTo paths against open redirects", () => {
    expect(sanitizeReturnTo("/?daily")).toBe("/?daily");
    expect(sanitizeReturnTo("/?room=X7K2P&auth_error=denied")).toBe("/?room=X7K2P");
    expect(sanitizeReturnTo("https://evil.example/phish")).toBe("/");
    expect(sanitizeReturnTo("//evil.example/phish")).toBe("/");
    expect(sanitizeReturnTo("/\\evil.example")).toBe("/");
    expect(sanitizeReturnTo(null)).toBe("/");
  });

  it("computes valid base64url SHA-256 PKCE challenges", async () => {
    // RFC 7636 Appendix B test vector
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = await computePkceChallenge(verifier);
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("detects Google OAuth configuration and falls back session secret cleanly", () => {
    expect(isGoogleAuthConfigured({})).toBe(false);
    expect(isGoogleAuthConfigured({ GOOGLE_CLIENT_ID: "id" })).toBe(false);
    expect(
      isGoogleAuthConfigured({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "sec" }),
    ).toBe(true);

    expect(getSessionSecret({ GOOGLE_CLIENT_SECRET: "sec" })).toBe("ghosted-session-v1:sec");
    expect(
      getSessionSecret({ GOOGLE_CLIENT_SECRET: "sec", AUTH_SESSION_SECRET: "custom" }),
    ).toBe("custom");
    expect(getSessionSecret({})).toBeNull();
  });

  it("enforces same-origin CSRF checks and detects HTTPS requests", () => {
    expect(
      isSameOriginRequest(
        new Request("https://ghosted.example/api/profile", {
          method: "DELETE",
          headers: { Origin: "https://ghosted.example", "Sec-Fetch-Site": "same-origin" },
        }),
      ),
    ).toBe(true);

    expect(
      isSameOriginRequest(
        new Request("https://ghosted.example/api/profile", {
          method: "DELETE",
          headers: { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" },
        }),
      ),
    ).toBe(false);

    expect(
      isSameOriginRequest(
        new Request("https://ghosted.example/api/auth/logout", {
          method: "POST",
          headers: { Referer: "https://evil.example/page" },
        }),
      ),
    ).toBe(false);

    // Reject requests missing Origin, Referer, and Sec-Fetch-Site
    expect(
      isSameOriginRequest(
        new Request("https://ghosted.example/api/profile", { method: "DELETE" }),
      ),
    ).toBe(false);

    // Allow Sec-Fetch-Site: same-origin even without explicit Origin
    expect(
      isSameOriginRequest(
        new Request("https://ghosted.example/api/profile", {
          method: "DELETE",
          headers: { "Sec-Fetch-Site": "same-origin" },
        }),
      ),
    ).toBe(true);

    // Reject Sec-Fetch-Site: same-site (subdomain)
    expect(
      isSameOriginRequest(
        new Request("https://ghosted.example/api/profile", {
          method: "DELETE",
          headers: {
            Origin: "https://sub.ghosted.example",
            "Sec-Fetch-Site": "same-site",
          },
        }),
      ),
    ).toBe(false);

    expect(isSecureRequest(new Request("https://ghosted.example/"))).toBe(true);
    expect(isSecureRequest(new Request("http://localhost:5173/"))).toBe(false);
    expect(
      isSecureRequest(
        new Request("http://internal/", { headers: { "X-Forwarded-Proto": "https" } }),
      ),
    ).toBe(true);
  });
});
