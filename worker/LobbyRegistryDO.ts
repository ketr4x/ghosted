import { DurableObject } from "cloudflare:workers";
import type { PublicRoomSummary } from "../shared/protocol";
import { sanitizeRoomCode } from "../shared/protocol";

const STALE_ROOM_MS = 15 * 60 * 1000;
const EMPTY_LOBBY_TTL_MS = 5 * 60 * 1000;
const ROOM_KEY_PREFIX = "room:";

export class LobbyRegistryDO extends DurableObject {
  private isExpired(room: PublicRoomSummary, now: number): boolean {
    const age = now - room.updatedAt;
    if (age > STALE_ROOM_MS) return true;

    const humanPlayers = Math.max(0, room.playerCount - room.botCount);
    if (room.phase === "lobby" && humanPlayers === 0 && room.spectatorCount === 0 && age > EMPTY_LOBBY_TTL_MS) {
      return true;
    }

    if (room.rules.visibility !== "public") {
      return true;
    }

    return false;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    if (request.method === "GET" && url.pathname === "/rooms") {
      const entries = await this.ctx.storage.list<PublicRoomSummary>({ prefix: ROOM_KEY_PREFIX });
      const active: PublicRoomSummary[] = [];
      const expiredKeys: string[] = [];

      for (const [key, summary] of entries) {
        if (this.isExpired(summary, now)) {
          expiredKeys.push(key);
        } else {
          active.push(summary);
        }
      }

      if (expiredKeys.length > 0) {
        await this.ctx.storage.delete(expiredKeys);
      }

      active.sort((a, b) => {
        const aLobby = a.phase === "lobby" ? 1 : 0;
        const bLobby = b.phase === "lobby" ? 1 : 0;
        if (aLobby !== bLobby) return bLobby - aLobby;
        return b.updatedAt - a.updatedAt;
      });

      return Response.json({ rooms: active });
    }

    if (request.method === "POST" && url.pathname === "/upsert") {
      try {
        const body = (await request.json()) as PublicRoomSummary;
        const code = sanitizeRoomCode(body.roomCode ?? "");
        if (!code) {
          return Response.json({ error: "Invalid roomCode" }, { status: 400 });
        }

        const key = `${ROOM_KEY_PREFIX}${code}`;
        if (body.rules?.visibility !== "public") {
          await this.ctx.storage.delete(key);
          return Response.json({ ok: true, removed: true });
        }

        const record: PublicRoomSummary = {
          ...body,
          roomCode: code,
          updatedAt: now,
        };
        await this.ctx.storage.put(key, record);
        return Response.json({ ok: true });
      } catch {
        return Response.json({ error: "Malformed JSON" }, { status: 400 });
      }
    }

    if (request.method === "DELETE" && url.pathname.startsWith("/room/")) {
      const code = sanitizeRoomCode(url.pathname.slice("/room/".length));
      if (code) {
        await this.ctx.storage.delete(`${ROOM_KEY_PREFIX}${code}`);
      }
      return Response.json({ ok: true });
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  }
}
