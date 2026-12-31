import {
  generateRoomCode,
  sanitizeRoomCode,
  type RoomRules,
} from "../shared/protocol";
import { GameRoomDO, type WorkerEnv } from "./GameRoomDO";
import { LobbyRegistryDO } from "./LobbyRegistryDO";
import { makeDailyPuzzle, type DailyPuzzle } from "../shared/daily";
import { getDictionary } from "../shared/dictionary";

export { GameRoomDO, LobbyRegistryDO };

let dailyPuzzle: DailyPuzzle | undefined;

interface CreateRoomBody {
  hostName?: string;
  rules?: Partial<RoomRules>;
  soloWithBots?: boolean;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "GET" && pathname === "/api/daily") {
      const date = new Date().toISOString().slice(0, 10);
      if (dailyPuzzle?.date !== date) dailyPuzzle = makeDailyPuzzle(date, getDictionary());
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
      const roomId = env.GAME_ROOMS.idFromName(code);
      const roomStub = env.GAME_ROOMS.get(roomId);
      const forwardReq = new Request(
        `https://room/ws?code=${encodeURIComponent(code)}`,
        request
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
