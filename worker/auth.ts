import {
  clearCookie,
  computePkceChallenge,
  formatCookie,
  generateRandomBase64Url,
  getSessionSecret,
  isGoogleAuthConfigured,
  isSameOriginRequest,
  isSecureRequest,
  parseCookies,
  sanitizeReturnTo,
  signToken,
  verifyToken,
} from "../shared/authTokens";
import { deriveDefaultNickname, type AuthUser, type UserProfile } from "../shared/profile";
import type { WorkerEnv } from "./GameRoomDO";

export { clearCookie, isGoogleAuthConfigured, isSameOriginRequest, isSecureRequest };

export const SESSION_COOKIE_NAME = "ghosted_session";
export const OAUTH_COOKIE_NAME = "ghosted_oauth";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const OAUTH_TTL_SECONDS = 10 * 60;

export interface SessionPayload {
  uid: string;
  name: string;
  picture?: string;
  iat: number;
  exp: number;
}

interface OAuthStatePayload {
  state: string;
  verifier: string;
  returnTo: string;
  exp: number;
}

interface GoogleTokenResponse {
  access_token?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfo {
  sub?: string;
  name?: string;
  given_name?: string;
  email?: string;
  picture?: string;
}

function appendAuthError(returnTo: string, code: string): string {
  try {
    const parsed = new URL(returnTo, "https://ghosted.local");
    parsed.searchParams.set("auth_error", code);
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return `/?auth_error=${encodeURIComponent(code)}`;
  }
}

export async function getAuthenticatedSession(
  request: Request,
  env: Pick<WorkerEnv, "AUTH_SESSION_SECRET" | "GOOGLE_CLIENT_SECRET">,
): Promise<SessionPayload | null> {
  const secret = getSessionSecret(env);
  if (!secret) return null;
  const cookies = parseCookies(request.headers.get("Cookie"));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  const payload = await verifyToken<SessionPayload>(token, secret);
  if (!payload || typeof payload.uid !== "string" || !payload.uid) return null;
  return payload;
}

export async function handleGoogleAuthStart(request: Request, env: WorkerEnv): Promise<Response> {
  if (!isGoogleAuthConfigured(env)) {
    return Response.json(
      { error: "Google sign-in is not configured on this server." },
      { status: 503 },
    );
  }
  const secret = getSessionSecret(env);
  if (!secret) {
    return Response.json(
      { error: "Session signing secret is not configured." },
      { status: 503 },
    );
  }

  const url = new URL(request.url);
  const isSecure = isSecureRequest(request);
  const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"));
  const state = generateRandomBase64Url(24);
  const verifier = generateRandomBase64Url(32);
  const challenge = await computePkceChallenge(verifier);

  const oauthToken = await signToken<OAuthStatePayload>(
    {
      state,
      verifier,
      returnTo,
      exp: Date.now() + OAUTH_TTL_SECONDS * 1000,
    },
    secret,
  );

  const redirectUri = `${url.origin}/api/auth/google/callback`;
  const googleUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  googleUrl.searchParams.set("client_id", env.GOOGLE_CLIENT_ID!.trim());
  googleUrl.searchParams.set("redirect_uri", redirectUri);
  googleUrl.searchParams.set("response_type", "code");
  googleUrl.searchParams.set("scope", "openid email profile");
  googleUrl.searchParams.set("state", state);
  googleUrl.searchParams.set("code_challenge", challenge);
  googleUrl.searchParams.set("code_challenge_method", "S256");
  googleUrl.searchParams.set("prompt", "select_account");

  const headers = new Headers();
  headers.set("Location", googleUrl.toString());
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.append(
    "Set-Cookie",
    formatCookie(OAUTH_COOKIE_NAME, oauthToken, {
      maxAge: OAUTH_TTL_SECONDS,
      secure: isSecure,
    }),
  );

  return new Response(null, { status: 302, headers });
}

export async function handleGoogleAuthCallback(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const isSecure = isSecureRequest(request);
  const secret = getSessionSecret(env);

  const redirectWithCleanup = (location: string, sessionCookie?: string): Response => {
    const headers = new Headers();
    headers.set("Location", location);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    headers.append("Set-Cookie", clearCookie(OAUTH_COOKIE_NAME, isSecure));
    if (sessionCookie) {
      headers.append("Set-Cookie", sessionCookie);
    }
    return new Response(null, { status: 302, headers });
  };

  if (!isGoogleAuthConfigured(env) || !secret) {
    return redirectWithCleanup(appendAuthError("/", "not_configured"));
  }

  const cookies = parseCookies(request.headers.get("Cookie"));
  const oauthCookie = cookies[OAUTH_COOKIE_NAME];
  const oauthState = oauthCookie ? await verifyToken<OAuthStatePayload>(oauthCookie, secret) : null;
  const returnTo = sanitizeReturnTo(oauthState?.returnTo);

  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    if (oauthError === "access_denied") {
      return redirectWithCleanup(returnTo);
    }
    return redirectWithCleanup(appendAuthError(returnTo, "google_denied"));
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!oauthState || !code || !state || state !== oauthState.state) {
    return redirectWithCleanup(appendAuthError(returnTo, "invalid_state"));
  }

  const redirectUri = `${url.origin}/api/auth/google/callback`;
  let tokenData: GoogleTokenResponse;
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID!.trim(),
        client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: oauthState.verifier,
      }).toString(),
    });
    if (!tokenRes.ok) {
      return redirectWithCleanup(appendAuthError(returnTo, "token_exchange_failed"));
    }
    tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  } catch {
    return redirectWithCleanup(appendAuthError(returnTo, "token_exchange_failed"));
  }

  if (!tokenData.access_token) {
    return redirectWithCleanup(appendAuthError(returnTo, "token_exchange_failed"));
  }

  let userInfo: GoogleUserInfo;
  try {
    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!infoRes.ok) {
      return redirectWithCleanup(appendAuthError(returnTo, "userinfo_failed"));
    }
    userInfo = (await infoRes.json()) as GoogleUserInfo;
  } catch {
    return redirectWithCleanup(appendAuthError(returnTo, "userinfo_failed"));
  }

  if (!userInfo.sub) {
    return redirectWithCleanup(appendAuthError(returnTo, "userinfo_failed"));
  }

  const safePicture =
    typeof userInfo.picture === "string" &&
    userInfo.picture.startsWith("https://") &&
    userInfo.picture.length <= 512
      ? userInfo.picture
      : undefined;

  const userId = `google:${userInfo.sub}`;
  const authUser: AuthUser = {
    id: userId,
    name: (userInfo.name || userInfo.given_name || "GhostPlayer").trim().slice(0, 60),
    nickname: deriveDefaultNickname(userInfo.given_name, userInfo.name),
    email: typeof userInfo.email === "string" ? userInfo.email.slice(0, 254) : undefined,
    picture: safePicture,
  };

  let profile: UserProfile | null = null;
  try {
    const profileStub = env.USER_PROFILES.get(env.USER_PROFILES.idFromName(userId));
    const upsertRes = await profileStub.fetch("https://profile/upsert-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user: authUser }),
    });
    if (upsertRes.ok) {
      profile = (await upsertRes.json()) as UserProfile;
    }
  } catch {
    return redirectWithCleanup(appendAuthError(returnTo, "profile_error"));
  }

  const issuedAt = Date.now();
  const sessionToken = await signToken<SessionPayload>(
    {
      uid: userId,
      name: profile?.user.name ?? authUser.name,
      picture: profile?.user.picture ?? authUser.picture,
      iat: issuedAt,
      exp: issuedAt + SESSION_TTL_SECONDS * 1000,
    },
    secret,
  );

  return redirectWithCleanup(
    returnTo,
    formatCookie(SESSION_COOKIE_NAME, sessionToken, {
      maxAge: SESSION_TTL_SECONDS,
      secure: isSecure,
    }),
  );
}

export async function handleLogout(request: Request, env: WorkerEnv): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return Response.json(
      { error: "Cross-origin request rejected" },
      { status: 403, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
    );
  }
  const session = await getAuthenticatedSession(request, env);
  if (session?.uid) {
    try {
      const stub = env.USER_PROFILES.get(env.USER_PROFILES.idFromName(session.uid));
      await stub.fetch("https://profile/revoke-sessions", { method: "POST" });
    } catch {
      // Always clear cookies even if DO revocation fails transiently
    }
  }
  const isSecure = isSecureRequest(request);
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  headers.append("Set-Cookie", clearCookie(SESSION_COOKIE_NAME, isSecure));
  headers.append("Set-Cookie", clearCookie(OAUTH_COOKIE_NAME, isSecure));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}
