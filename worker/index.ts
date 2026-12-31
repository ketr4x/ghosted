import {
  generateRoomCode,
  sanitizeRoomCode,
  type RoomRules,
} from "../shared/protocol";
import {
  GameRoomDO,
  INTERNAL_AUTH_USER_HEADER,
  type WorkerEnv,
} from "./GameRoomDO";
import { LobbyRegistryDO } from "./LobbyRegistryDO";
import { UserProfileDO } from "./UserProfileDO";
import {
  clearCookie,
  getAuthenticatedSession,
  handleGoogleAuthCallback,
  handleGoogleAuthStart,
  handleLogout,
  isGoogleAuthConfigured,
  isSameOriginRequest,
  isSecureRequest,
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "./auth";
import { LEGAL_RESPONSE_HEADERS, renderPrivacyPage, renderTermsPage } from "./legal";
import {
  DAILY_GOAL,
  DAILY_STRIKES,
  dailyPaths,
  makeDailyPuzzle,
  playDaily,
  type DailyMove,
  type DailyPuzzle,
} from "../shared/daily";
import { getDictionary } from "../shared/dictionary";
import {
  isValidUtcDateString,
  utcDateToday,
  utcDayIndex,
  type AuthMeResponse,
  type DailyPuzzleRecord,
  type UserProfile,
} from "../shared/profile";

export { GameRoomDO, LobbyRegistryDO, UserProfileDO };

const dailyPuzzleCache = new Map<string, DailyPuzzle>();

function getDailyPuzzleForDate(date: string): DailyPuzzle {
  let puzzle = dailyPuzzleCache.get(date);
  if (!puzzle) {
    puzzle = makeDailyPuzzle(date, getDictionary());
    if (dailyPuzzleCache.size > 4) {
      dailyPuzzleCache.clear();
    }
    dailyPuzzleCache.set(date, puzzle);
  }
  return puzzle;
}

interface CreateRoomBody {
  hostName?: string;
  rules?: Partial<RoomRules>;
  soloWithBots?: boolean;
}

interface SubmitDailyBody {
  date?: string;
  moves?: DailyMove[];
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // --- Legal pages (server-rendered HTML for users & OAuth verification crawlers) ---
    if ((request.method === "GET" || request.method === "HEAD") && (pathname === "/privacy" || pathname === "/privacy/")) {
      const html = renderPrivacyPage({ origin: url.origin, supportEmail: env.SUPPORT_EMAIL });
      return new Response(request.method === "HEAD" ? null : html, {
        status: 200,
        headers: LEGAL_RESPONSE_HEADERS,
      });
    }

    if ((request.method === "GET" || request.method === "HEAD") && (pathname === "/terms" || pathname === "/terms/")) {
      const html = renderTermsPage({ origin: url.origin, supportEmail: env.SUPPORT_EMAIL });
      return new Response(request.method === "HEAD" ? null : html, {
        status: 200,
        headers: LEGAL_RESPONSE_HEADERS,
      });
    }

    // --- Optional Google Auth routes ---
    if (request.method === "GET" && pathname === "/api/auth/google") {
      return handleGoogleAuthStart(request, env);
    }

    if (request.method === "GET" && pathname === "/api/auth/google/callback") {
      return handleGoogleAuthCallback(request, env);
    }

    if (request.method === "POST" && pathname === "/api/auth/logout") {
      return handleLogout(request);
    }

    if (request.method === "GET" && pathname === "/api/auth/me") {
      const configured = isGoogleAuthConfigured(env);
      const session = await getAuthenticatedSession(request, env);
      if (!session) {
        return Response.json(
          { configured, user: null, profile: null } satisfies AuthMeResponse,
          { headers: { "Cache-Control": "no-store" } },
        );
      }

      const stub = env.USER_PROFILES.get(env.USER_PROFILES.idFromName(session.uid));
      const profileRes = await stub.fetch("https://profile/profile");
      if (!profileRes.ok) {
        const headers = new Headers({
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        headers.append("Set-Cookie", clearCookie(SESSION_COOKIE_NAME, isSecureRequest(request)));
        return new Response(
          JSON.stringify({ configured, user: null, profile: null } satisfies AuthMeResponse),
          { status: 200, headers },
        );
      }
      const profile = (await profileRes.json()) as UserProfile;
      return Response.json(
        { configured, user: profile.user, profile } satisfies AuthMeResponse,
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    // --- Authenticated Profile & Stats routes ---
    if (request.method === "GET" && pathname === "/api/profile") {
      const session = await getAuthenticatedSession(request, env);
      if (!session) {
        return Response.json({ error: "Not signed in" }, { status: 401 });
      }
      const stub = env.USER_PROFILES.get(env.USER_PROFILES.idFromName(session.uid));
      return stub.fetch("https://profile/profile");
    }

    if (request.method === "DELETE" && pathname === "/api/profile") {
      if (!isSameOriginRequest(request)) {
        return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
      }
      const session = await getAuthenticatedSession(request, env);
      if (!session) {
        return Response.json({ error: "Not signed in" }, { status: 401 });
      }
      const stub = env.USER_PROFILES.get(env.USER_PROFILES.idFromName(session.uid));
      await stub.fetch("https://profile/profile", { method: "DELETE" });

      const isSecure = isSecureRequest(request);
      const headers = new Headers({
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      headers.append("Set-Cookie", clearCookie(SESSION_COOKIE_NAME, isSecure));
      headers.append("Set-Cookie", clearCookie(OAUTH_COOKIE_NAME, isSecure));
      return new Response(JSON.stringify({ ok: true, deleted: true }), { status: 200, headers });
    }

    if (request.method === "PATCH" && pathname === "/api/profile/nickname") {
      if (!isSameOriginRequest(request)) {
        return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
      }
      const session = await getAuthenticatedSession(request, env);
      if (!session) {
        return Response.json({ error: "Not signed in" }, { status: 401 });
      }
      const body = await request.text();
      const stub = env.USER_PROFILES.get(env.USER_PROFILES.idFromName(session.uid));
      return stub.fetch("https://profile/nickname", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body,
      });
    }

    if (request.method === "POST" && pathname === "/api/profile/daily") {
      if (!isSameOriginRequest(request)) {
        return Response.json({ error: "Cross-origin request rejected" }, { status: 403 });
      }
      const session = await getAuthenticatedSession(request, env);
      if (!session) {
        return Response.json({ error: "Not signed in" }, { status: 401 });
      }

      const body = (await request.json().catch(() => null)) as SubmitDailyBody | null;
      const date = typeof body?.date === "string" ? body.date : "";
      if (!isValidUtcDateString(date)) {
        return Response.json({ error: "Invalid puzzle date" }, { status: 400 });
      }

      const today = utcDateToday();
      const dayDiff = utcDayIndex(today) - utcDayIndex(date);
      if (dayDiff < 0 || dayDiff > 1) {
        return Response.json({ error: "Puzzle date is outside submission window" }, { status: 400 });
      }

      const rawMoves = Array.isArray(body?.moves) ? body.moves : null;
      const maxMoves = DAILY_GOAL + DAILY_STRIKES.length;
      if (
        !rawMoves ||
        rawMoves.length === 0 ||
        rawMoves.length > maxMoves ||
        !rawMoves.every(
          (m) =>
            m &&
            (m.side === "left" || m.side === "right") &&
            typeof m.letter === "string" &&
            /^[a-z]$/i.test(m.letter),
        )
      ) {
        return Response.json({ error: "Invalid daily moves" }, { status: 400 });
      }

      const normalizedMoves: DailyMove[] = rawMoves.map((m) => ({
        side: m.side,
        letter: m.letter.toLowerCase(),
      }));

      const puzzle = getDailyPuzzleForDate(date);
      const board = dailyPaths(puzzle);
      const game = playDaily(board, normalizedMoves);
      if (!game.done) {
        return Response.json({ error: "Daily puzzle is not finished yet" }, { status: 400 });
      }

      const record: DailyPuzzleRecord = {
        date,
        seed: puzzle.seed,
        won: game.won,
        score: game.score,
        strikes: game.strikes,
        moves: normalizedMoves.slice(0, game.turns.length),
        completedAt: Date.now(),
      };

      const stub = env.USER_PROFILES.get(env.USER_PROFILES.idFromName(session.uid));
      return stub.fetch("https://profile/record-daily", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ record }),
      });
    }

    // --- Game & Room routes ---
    if (request.method === "GET" && pathname === "/api/daily") {
      const date = utcDateToday();
      const dailyPuzzle = getDailyPuzzleForDate(date);
      return Response.json(dailyPuzzle, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    // GET /api/rooms — list active public rooms
    if (request.method === "GET" && pathname === "/api/rooms") {
      const lobbyId = env.LOBBY_REGISTRY.idFromName("global");
      const stub = env.LOBBY_REGISTRY.get(lobbyId);
      return stub.fetch("https://lobby/rooms", { method: "GET" });
    }

    // POST /api/rooms — create and initialize a new game room
    if (request.method === "POST" && pathname === "/api/rooms") {
      const body = (await request.json().catch(() => ({}))) as CreateRoomBody;

      for (let attempt = 0; attempt < 4; attempt++) {
        const roomCode = generateRoomCode(5);
        const roomStub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomCode));
        const initRes = await roomStub.fetch("https://room/init", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            roomCode,
            hostName: body.hostName,
            rules: body.rules,
            soloWithBots: Boolean(body.soloWithBots),
          }),
        });
        if (initRes.status === 409) continue;
        if (initRes.ok) return Response.json({ roomCode });
        break;
      }
      return Response.json({ error: "Failed to initialize room" }, { status: 500 });
    }

    // GET /api/rooms/:code — fetch room summary
    if (request.method === "GET" && pathname.startsWith("/api/rooms/")) {
      const rawCode = pathname.slice("/api/rooms/".length);
      const code = sanitizeRoomCode(rawCode);
      if (!code) {
        return Response.json({ error: "Invalid room code" }, { status: 400 });
      }
      const roomId = env.GAME_ROOMS.idFromName(code);
      const roomStub = env.GAME_ROOMS.get(roomId);
      return roomStub.fetch(`https://room/summary?code=${encodeURIComponent(code)}`);
    }

    // GET /ws/room/:code — upgrade WebSocket into the room's Durable Object
    if (pathname.startsWith("/ws/room/")) {
      const rawCode = pathname.slice("/ws/room/".length);
      const code = sanitizeRoomCode(rawCode);
      if (!code) {
        return Response.json({ error: "Invalid room code" }, { status: 400 });
      }
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 });
      }

      const session = await getAuthenticatedSession(request, env);
      const forwardHeaders = new Headers(request.headers);
      forwardHeaders.delete(INTERNAL_AUTH_USER_HEADER);
      if (session?.uid) {
        forwardHeaders.set(INTERNAL_AUTH_USER_HEADER, session.uid);
      }

      const roomId = env.GAME_ROOMS.idFromName(code);
      const roomStub = env.GAME_ROOMS.get(roomId);
      const forwardReq = new Request(
        `https://room/ws?code=${encodeURIComponent(code)}`,
        {
          method: request.method,
          headers: forwardHeaders,
        },
      );
      return roomStub.fetch(forwardReq);
    }

    if (pathname.startsWith("/api/")) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
};
