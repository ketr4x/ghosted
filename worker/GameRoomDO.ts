import { DurableObject } from "cloudflare:workers";
import { planBotChallengeDefense, planBotTurn } from "../shared/bot";
import { getDictionary } from "../shared/dictionary";
import {
  EngineError,
  GameEngine,
  type RoundResolutionSummary,
  type SerializedEngineState,
} from "../shared/engine";
import {
  clampRules,
  sanitizePlayerName,
  sanitizeRoomCode,
  type ClientMessage,
  type PublicRoomSummary,
  type RoomRules,
  type ServerMessage,
  type SfxEventType,
  type Side,
} from "../shared/protocol";
import type { MatchHistoryEntry } from "../shared/profile";

export const INTERNAL_AUTH_USER_HEADER = "X-Ghosted-User-Id";

export interface WorkerEnv {
  GAME_ROOMS: DurableObjectNamespace;
  LOBBY_REGISTRY: DurableObjectNamespace;
  USER_PROFILES: DurableObjectNamespace;
  ASSETS?: Fetcher;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  AUTH_SESSION_SECRET?: string;
  SUPPORT_EMAIL?: string;
}

interface SocketAttachment {
  connId: string;
  playerId: string | null;
  authUserId: string | null;
}

interface MatchTrackingState {
  matchId: string | null;
  recorded: boolean;
}

type BotAction =
  | {
      at: number;
      kind: "tell";
      botId: string;
      side: Side;
      letter: string | null;
      roundNumber: number;
      moveCount: number;
    }
  | {
      at: number;
      kind: "play";
      botId: string;
      side: Side;
      letter: string;
      roundNumber: number;
      moveCount: number;
    }
  | {
      at: number;
      kind: "challenge";
      botId: string;
      roundNumber: number;
      moveCount: number;
    }
  | {
      at: number;
      kind: "challenge_type";
      botId: string;
      typedText: string;
      roundNumber: number;
      challengeStartedAt: number;
    }
  | {
      at: number;
      kind: "challenge_submit";
      botId: string;
      word: string;
      roundNumber: number;
      challengeStartedAt: number;
    }
  | {
      at: number;
      kind: "challenge_fold";
      botId: string;
      roundNumber: number;
      challengeStartedAt: number;
    };

interface InitPayload {
  roomCode?: string;
  hostName?: string;
  rules?: Partial<RoomRules>;
  soloWithBots?: boolean;
}

const STORAGE_ENGINE_KEY = "engineState";
const STORAGE_BOT_SCHEDULE_KEY = "botSchedule";
const STORAGE_HOST_HINT_KEY = "hostNameHint";
const STORAGE_PLAYER_USERS_KEY = "playerAuthUserIds";
const STORAGE_RECONNECT_TOKENS_KEY = "playerReconnectTokens";
const STORAGE_MATCH_TRACKING_KEY = "matchTracking";
const STORAGE_IDLE_CLEANUP_KEY = "idleCleanupAt";
const MAX_WS_MESSAGE_BYTES = 4096;
const IDLE_ROOM_TTL_MS = 30 * 60 * 1000;

export class GameRoomDO extends DurableObject<WorkerEnv> {
  private engine: GameEngine | null = null;
  private initialized = false;
  private botSchedule: BotAction[] = [];
  private hostNameHint: string | null = null;
  private playerAuthUserIds: Record<string, string> = {};
  private playerReconnectTokens: Record<string, string> = {};
  private matchTracking: MatchTrackingState = { matchId: null, recorded: false };
  private idleCleanupAt: number | null = null;

  private async ensureLoaded(roomCodeHint?: string): Promise<GameEngine> {
    if (this.engine) {
      if (roomCodeHint && this.engine.roomCode === "ROOM") {
        this.engine.roomCode = sanitizeRoomCode(roomCodeHint) || this.engine.roomCode;
      }
      return this.engine;
    }

    const dict = getDictionary();
    const [
      savedEngine,
      savedSchedule,
      savedHostHint,
      savedPlayerUsers,
      savedReconnectTokens,
      savedMatchTracking,
      savedIdleCleanupAt,
    ] = await Promise.all([
      this.ctx.storage.get<SerializedEngineState>(STORAGE_ENGINE_KEY),
      this.ctx.storage.get<BotAction[]>(STORAGE_BOT_SCHEDULE_KEY),
      this.ctx.storage.get<string>(STORAGE_HOST_HINT_KEY),
      this.ctx.storage.get<Record<string, string>>(STORAGE_PLAYER_USERS_KEY),
      this.ctx.storage.get<Record<string, string>>(STORAGE_RECONNECT_TOKENS_KEY),
      this.ctx.storage.get<MatchTrackingState>(STORAGE_MATCH_TRACKING_KEY),
      this.ctx.storage.get<number>(STORAGE_IDLE_CLEANUP_KEY),
    ]);

    this.botSchedule = Array.isArray(savedSchedule) ? savedSchedule : [];
    this.hostNameHint = typeof savedHostHint === "string" ? savedHostHint : null;
    this.playerAuthUserIds =
      savedPlayerUsers && typeof savedPlayerUsers === "object" ? { ...savedPlayerUsers } : {};
    this.playerReconnectTokens =
      savedReconnectTokens && typeof savedReconnectTokens === "object"
        ? { ...savedReconnectTokens }
        : {};
    this.matchTracking =
      savedMatchTracking && typeof savedMatchTracking === "object"
        ? {
            matchId: typeof savedMatchTracking.matchId === "string" ? savedMatchTracking.matchId : null,
            recorded: Boolean(savedMatchTracking.recorded),
          }
        : { matchId: null, recorded: false };
    this.idleCleanupAt = typeof savedIdleCleanupAt === "number" ? savedIdleCleanupAt : null;

    if (savedEngine) {
      this.initialized = true;
      this.engine = GameEngine.hydrate(savedEngine, dict);
    } else {
      const code = roomCodeHint ? sanitizeRoomCode(roomCodeHint) : "ROOM";
      this.engine = new GameEngine(code || "ROOM", dict);
    }

    return this.engine;
  }

  private async persist(): Promise<void> {
    if (!this.engine) return;
    const entries: Record<string, unknown> = {
      [STORAGE_ENGINE_KEY]: this.engine.serialize(),
      [STORAGE_BOT_SCHEDULE_KEY]: this.botSchedule,
      [STORAGE_PLAYER_USERS_KEY]: this.playerAuthUserIds,
      [STORAGE_RECONNECT_TOKENS_KEY]: this.playerReconnectTokens,
      [STORAGE_MATCH_TRACKING_KEY]: this.matchTracking,
    };
    if (this.hostNameHint) {
      entries[STORAGE_HOST_HINT_KEY] = this.hostNameHint;
    }
    if (this.idleCleanupAt !== null) {
      entries[STORAGE_IDLE_CLEANUP_KEY] = this.idleCleanupAt;
    } else {
      await this.ctx.storage.delete(STORAGE_IDLE_CLEANUP_KEY);
    }
    await this.ctx.storage.put(entries);
  }

  private prunePlayerMaps(): void {
    if (!this.engine) return;
    const activeIds = new Set(this.engine.players.map((p) => p.id));
    for (const playerId of Object.keys(this.playerAuthUserIds)) {
      if (!activeIds.has(playerId)) {
        delete this.playerAuthUserIds[playerId];
      }
    }
    for (const playerId of Object.keys(this.playerReconnectTokens)) {
      if (!activeIds.has(playerId)) {
        delete this.playerReconnectTokens[playerId];
      }
    }
  }

  private updateIdleCleanupTimer(now: number): void {
    if (!this.engine) return;
    if (this.engine.getConnectedHumanCount() === 0) {
      if (this.idleCleanupAt === null) {
        this.idleCleanupAt = now + IDLE_ROOM_TTL_MS;
      }
    } else {
      this.idleCleanupAt = null;
    }
  }

  private async purgeIdleRoom(): Promise<void> {
    const roomCode = this.engine?.roomCode;
    if (roomCode) {
      try {
        const lobbyId = this.env.LOBBY_REGISTRY.idFromName("global");
        const stub = this.env.LOBBY_REGISTRY.get(lobbyId);
        await stub.fetch(`https://lobby/room/${encodeURIComponent(roomCode)}`, {
          method: "DELETE",
        });
      } catch {
        // Best-effort lobby removal
      }
    }
    this.engine = null;
    this.initialized = false;
    this.botSchedule = [];
    this.hostNameHint = null;
    this.playerAuthUserIds = {};
    this.playerReconnectTokens = {};
    this.matchTracking = { matchId: null, recorded: false };
    this.idleCleanupAt = null;
    await this.ctx.storage.deleteAll();
  }

  private beginMatchTracking(): void {
    this.prunePlayerMaps();
    this.matchTracking = {
      matchId: crypto.randomUUID(),
      recorded: false,
    };
  }

  private async recordMatchStatsIfNeeded(now: number): Promise<void> {
    if (!this.engine || this.engine.phase !== "game_over" || this.matchTracking.recorded) {
      return;
    }

    const matchId = this.matchTracking.matchId ?? crypto.randomUUID();
    this.matchTracking = { matchId, recorded: true };

    const contestants = this.engine.players.filter((p) => p.role === "player");
    if (contestants.length === 0) return;

    const winner =
      contestants.find((p) => p.id === this.engine!.winnerId) ??
      contestants.find((p) => p.status === "alive") ??
      contestants[0];

    const sortedBoard = [...contestants].sort((a, b) => {
      if (a.id === winner?.id) return -1;
      if (b.id === winner?.id) return 1;
      if (a.strikes !== b.strikes) return a.strikes - b.strikes;
      return b.stats.lettersPlayed - a.stats.lettersPlayed;
    });

    const botCount = contestants.filter((p) => p.isBot).length;
    const humanCount = contestants.length - botCount;
    const maxStrikes = this.engine.rules.strikeWord.length;
    const winnerName = winner?.name ?? "Unknown";

    const tasks: Promise<unknown>[] = [];
    for (let i = 0; i < sortedBoard.length; i++) {
      const player = sortedBoard[i];
      if (player.isBot) continue;
      const authUserId = this.playerAuthUserIds[player.id];
      if (!authUserId) continue;

      const entry: MatchHistoryEntry = {
        matchId,
        roomCode: this.engine.roomCode,
        playedAt: now,
        won: player.id === winner?.id,
        placement: i + 1,
        playerCount: contestants.length,
        humanCount,
        botCount,
        rounds: this.engine.roundNumber,
        strikes: player.strikes,
        maxStrikes,
        strikeWord: this.engine.rules.strikeWord,
        lettersPlayed: player.stats.lettersPlayed,
        challengesWon: player.stats.challengesWon,
        challengesLost: player.stats.challengesLost,
        bluffsSurvived: player.stats.bluffsSurvived,
        wordsCompleted: player.stats.wordsCompleted,
        winnerName,
      };

      const stub = this.env.USER_PROFILES.get(this.env.USER_PROFILES.idFromName(authUserId));
      tasks.push(
        stub
          .fetch("https://profile/record-match", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ entry }),
          })
          .catch(() => {
            // Best-effort stats persistence — never disrupt active game room
          }),
      );
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }

    // Clear auth IDs of disconnected players once match stats are recorded so they do not linger.
    for (const player of this.engine.players) {
      if (!player.connected) {
        delete this.playerAuthUserIds[player.id];
      }
    }
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore closed/broken socket during send
    }
  }

  private broadcastRaw(msg: ServerMessage, excludeConnId?: string): void {
    const serialized = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeConnId) {
        const att = ws.deserializeAttachment() as SocketAttachment | null;
        if (att?.connId === excludeConnId) continue;
      }
      try {
        ws.send(serialized);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  private broadcastSfx(event: SfxEventType, payload?: Record<string, unknown>): void {
    this.broadcastRaw({ type: "sfx_event", event, payload });
  }

  private broadcastState(now: number, excludeConnId?: string): void {
    if (!this.engine) return;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (!att?.playerId || att.connId === excludeConnId) continue;
      const snapshot = this.engine.getSnapshotFor(att?.playerId ?? null, now);
      this.sendTo(ws, { type: "state", snapshot });
    }
  }

  private emitResolutionSfx(resolved: RoundResolutionSummary): void {
    const { result, becameGhost, gameOver } = resolved;
    switch (result.reason) {
      case "completed_word":
        this.broadcastSfx("word_completed", {
          word: result.triggerWord,
          playerId: result.strikePlayerId,
        });
        break;
      case "timeout":
        this.broadcastSfx("timeout", { playerId: result.strikePlayerId });
        break;
      case "challenge_proven_real":
        this.broadcastSfx("challenge_win_bluffer", {
          word: result.triggerWord,
          strikePlayerId: result.strikePlayerId,
        });
        break;
      case "challenge_bluff_caught":
      case "challenge_bluff_folded":
        this.broadcastSfx("challenge_win_challenger", {
          strikePlayerId: result.strikePlayerId,
        });
        break;
    }

    if (becameGhost) {
      this.broadcastSfx("ghost_transform", {
        playerId: result.strikePlayerId,
        playerName: result.strikePlayerName,
      });
    }
    if (gameOver) {
      this.broadcastSfx("game_over", { winnerId: this.engine?.winnerId ?? null });
    }
  }

  private planBotActionsIfNeeded(now: number): void {
    this.botSchedule = [];
    if (!this.engine) return;

    const engine = this.engine;
    const dict = engine.dict;

    if (engine.phase === "playing" && engine.activePlayerId) {
      const active = engine.getPlayer(engine.activePlayerId);
      if (!active?.isBot) return;

      const canChallenge =
        engine.fragment.length >= 1 &&
        engine.lastMoverId !== null &&
        engine.lastMoverId !== active.id;

      const plan = planBotTurn(
        dict,
        engine.fragment,
        engine.rules.minWordLength,
        active.botPersonality ?? "tactician",
        canChallenge,
        engine.rules.turnSeconds
      );

      const moveCount = engine.currentMoves.length;
      for (const tell of plan.tells) {
        this.botSchedule.push({
          at: now + tell.delayMs,
          kind: "tell",
          botId: active.id,
          side: tell.side,
          letter: tell.letter,
          roundNumber: engine.roundNumber,
          moveCount,
        });
      }

      if (plan.action === "challenge") {
        this.botSchedule.push({
          at: now + plan.executeDelayMs,
          kind: "challenge",
          botId: active.id,
          roundNumber: engine.roundNumber,
          moveCount,
        });
      } else {
        this.botSchedule.push({
          at: now + plan.executeDelayMs,
          kind: "play",
          botId: active.id,
          side: plan.side,
          letter: plan.letter,
          roundNumber: engine.roundNumber,
          moveCount,
        });
      }
    } else if (engine.phase === "challenge" && engine.challenge) {
      const accused = engine.getPlayer(engine.challenge.accusedId);
      if (!accused?.isBot) return;

      const plan = planBotChallengeDefense(
        dict,
        engine.challenge.fragment,
        engine.rules.minWordLength,
        engine.rules.challengeSeconds
      );

      const challengeStartedAt = engine.challenge.startedAt;
      for (const step of plan.steps) {
        this.botSchedule.push({
          at: now + step.delayMs,
          kind: "challenge_type",
          botId: accused.id,
          typedText: step.typedText,
          roundNumber: engine.roundNumber,
          challengeStartedAt,
        });
      }

      if (plan.rejectedAttempts) {
        for (const attempt of plan.rejectedAttempts) {
          this.botSchedule.push({
            at: now + attempt.delayMs,
            kind: "challenge_submit",
            botId: accused.id,
            word: attempt.word,
            roundNumber: engine.roundNumber,
            challengeStartedAt,
          });
        }
      }

      if (plan.hasWord && plan.submitWord && plan.submitAtMs !== undefined) {
        this.botSchedule.push({
          at: now + plan.submitAtMs,
          kind: "challenge_submit",
          botId: accused.id,
          word: plan.submitWord,
          roundNumber: engine.roundNumber,
          challengeStartedAt,
        });
      } else if (plan.foldAtMs !== undefined) {
        this.botSchedule.push({
          at: now + plan.foldAtMs,
          kind: "challenge_fold",
          botId: accused.id,
          roundNumber: engine.roundNumber,
          challengeStartedAt,
        });
      }
    }

    this.botSchedule.sort((a, b) => a.at - b.at);
  }

  private async scheduleNextAlarm(): Promise<void> {
    if (!this.engine) return;

    const candidates: number[] = [];

    if (this.engine.phase === "playing" && this.engine.turnDeadlineAt !== null) {
      candidates.push(this.engine.turnDeadlineAt);
    }
    if (this.engine.phase === "challenge" && this.engine.challenge) {
      candidates.push(this.engine.challenge.deadlineAt);
    }
    if (
      this.engine.phase === "round_result" &&
      this.engine.roundResult &&
      !this.engine.roundResult.paused &&
      this.engine.roundResult.nextRoundAt !== null
    ) {
      candidates.push(this.engine.roundResult.nextRoundAt);
    }
    if (this.botSchedule.length > 0) {
      candidates.push(this.botSchedule[0].at);
    }
    if (this.idleCleanupAt !== null) {
      candidates.push(this.idleCleanupAt);
    }

    if (candidates.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }

    const nextAt = Math.min(...candidates);
    await this.ctx.storage.setAlarm(Math.max(Date.now(), nextAt));
  }

  private async syncLobby(): Promise<void> {
    if (!this.engine) return;
    try {
      const lobbyId = this.env.LOBBY_REGISTRY.idFromName("global");
      const stub = this.env.LOBBY_REGISTRY.get(lobbyId);

      const hasHumans = this.engine.players.some((p) => !p.isBot && p.connected);
      if (this.engine.rules.visibility !== "public" || !hasHumans) {
        await stub.fetch(`https://lobby/room/${encodeURIComponent(this.engine.roomCode)}`, {
          method: "DELETE",
        });
        return;
      }

      const summary: PublicRoomSummary = this.engine.getPublicSummary(Date.now());
      await stub.fetch("https://lobby/upsert", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(summary),
      });
    } catch {
      // Best-effort lobby sync — never disrupt active game room
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/init") {
      const body = (await request.json().catch(() => ({}))) as InitPayload;
      const code = body.roomCode ? sanitizeRoomCode(body.roomCode) : "ROOM";
      const engine = await this.ensureLoaded(code);
      if (this.initialized) return Response.json({ error: "Code in use" }, { status: 409 });
      this.initialized = true;
      const now = Date.now();

      if (code) {
        engine.roomCode = code;
      }
      if (body.hostName && body.hostName.trim().length > 0) {
        this.hostNameHint = sanitizePlayerName(body.hostName);
      }
      if (body.soloWithBots && engine.phase === "lobby" && !body.rules?.visibility) {
        engine.rules = clampRules({ visibility: "private" }, engine.rules);
      }
      if (body.rules && engine.phase === "lobby") {
        engine.rules = clampRules(body.rules, engine.rules);
      }
      if (body.soloWithBots && engine.phase === "lobby" && engine.players.length === 0) {
        engine.seedBots(3, now);
      }

      engine.updatedAt = now;
      this.updateIdleCleanupTimer(now);
      await this.persist();
      await this.scheduleNextAlarm();
      await this.syncLobby();

      const summary = engine.getPublicSummary(now);
      if (this.hostNameHint && !engine.players.some((p) => !p.isBot)) {
        summary.hostName = this.hostNameHint;
      }
      return Response.json({ ok: true, summary });
    }

    if (request.method === "GET" && url.pathname === "/summary") {
      const codeParam = url.searchParams.get("code") ?? undefined;
      const engine = await this.ensureLoaded(codeParam);
      if (!this.initialized) return Response.json({ error: "Room not found" }, { status: 404 });
      const summary = engine.getPublicSummary(Date.now());
      if (this.hostNameHint && !engine.players.some((p) => !p.isBot)) {
        summary.hostName = this.hostNameHint;
      }
      return Response.json(summary);
    }

    if (url.pathname === "/ws") {
      const upgradeHeader = request.headers.get("Upgrade");
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 });
      }

      const codeParam = url.searchParams.get("code") ?? undefined;
      await this.ensureLoaded(codeParam);

      const authUserId = request.headers.get(INTERNAL_AUTH_USER_HEADER)?.trim() || null;

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const connId = crypto.randomUUID();
      const attachment: SocketAttachment = { connId, playerId: null, authUserId };

      this.ctx.acceptWebSocket(server, [connId]);
      server.serializeAttachment(attachment);

      return new Response(null, { status: 101, webSocket: client });
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const byteLength =
      typeof message === "string" ? message.length : message.byteLength;
    if (byteLength > MAX_WS_MESSAGE_BYTES) {
      this.sendTo(ws, { type: "error", message: "Message too large", code: "MESSAGE_TOO_LARGE" });
      return;
    }

    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    let parsed: ClientMessage;
    try {
      parsed = JSON.parse(raw) as ClientMessage;
    } catch {
      this.sendTo(ws, { type: "error", message: "Invalid JSON message", code: "BAD_JSON" });
      return;
    }

    if (!parsed || typeof parsed !== "object" || typeof parsed.type !== "string") {
      this.sendTo(ws, { type: "error", message: "Malformed message", code: "BAD_MESSAGE" });
      return;
    }

    const now = Date.now();
    if (parsed.type === "ping") {
      this.sendTo(ws, {
        type: "pong",
        clientTime: typeof parsed.clientTime === "number" ? parsed.clientTime : now,
        serverNow: now,
      });
      return;
    }

    const engine = await this.ensureLoaded();
    const att = (ws.deserializeAttachment() as SocketAttachment | null) ?? {
      connId: crypto.randomUUID(),
      playerId: null,
      authUserId: null,
    };

    try {
      if (!this.initialized) {
        ws.close(4004, "Room not found");
        return;
      }

      if (parsed.type === "join") {
        const requestedPlayerId =
          typeof parsed.playerId === "string" && parsed.playerId.trim().length > 0
            ? parsed.playerId.trim()
            : undefined;
        const providedToken =
          typeof parsed.reconnectToken === "string" && parsed.reconnectToken.trim().length > 0
            ? parsed.reconnectToken.trim()
            : undefined;

        // Prevent seat hijacking: only allow reclaiming an existing playerId with a valid
        // private reconnectToken or a matching server-verified Google account ID.
        let authorizedPlayerId: string | undefined;
        if (requestedPlayerId) {
          const existing = engine.players.find((p) => p.id === requestedPlayerId && !p.isBot);
          if (existing) {
            const expectedToken = this.playerReconnectTokens[existing.id];
            const expectedAuthUid = this.playerAuthUserIds[existing.id];
            const tokenMatches = Boolean(expectedToken && providedToken && expectedToken === providedToken);
            const authMatches = Boolean(expectedAuthUid && att.authUserId && expectedAuthUid === att.authUserId);
            if (tokenMatches || authMatches) {
              authorizedPlayerId = existing.id;
            }
          }
        }

        const { player, isNew } = engine.addOrReconnectPlayer({
          name: typeof parsed.name === "string" ? parsed.name : "GhostPlayer",
          playerId: authorizedPlayerId,
          asSpectator: Boolean(parsed.asSpectator),
          now,
        });

        // Close any stale duplicate sockets belonging to the same playerId
        for (const other of this.ctx.getWebSockets()) {
          if (other === ws) continue;
          const otherAtt = other.deserializeAttachment() as SocketAttachment | null;
          if (otherAtt?.playerId === player.id) {
            other.serializeAttachment({ ...otherAtt, playerId: null } satisfies SocketAttachment);
            try {
              other.close(4002, "Reconnected elsewhere");
            } catch {
              // ignore
            }
          }
        }

        const updatedAtt: SocketAttachment = {
          connId: att.connId,
          playerId: player.id,
          authUserId: att.authUserId ?? null,
        };
        ws.serializeAttachment(updatedAtt);

        if (updatedAtt.authUserId) {
          this.playerAuthUserIds[player.id] = updatedAtt.authUserId;
        }
        if (!this.playerReconnectTokens[player.id]) {
          this.playerReconnectTokens[player.id] = crypto.randomUUID();
        }
        this.updateIdleCleanupTimer(now);

        this.sendTo(ws, {
          type: "welcome",
          playerId: player.id,
          reconnectToken: this.playerReconnectTokens[player.id],
          snapshot: engine.getSnapshotFor(player.id, now),
        });

        if (isNew) {
          this.broadcastSfx("player_join", { playerId: player.id, playerName: player.name });
        }
        this.broadcastState(now, updatedAtt.connId);
        await this.persist();
        await this.scheduleNextAlarm();
        await this.syncLobby();
        return;
      }

      const actorId = att.playerId;
      if (!actorId) {
        this.sendTo(ws, { type: "error", message: "Join the room first", code: "NOT_JOINED" });
        return;
      }

      const expired = engine.resolveExpiredTurn(now);
      if (expired) {
        this.botSchedule = [];
        this.emitResolutionSfx(expired);
        await this.recordMatchStatsIfNeeded(now);
        this.broadcastState(now);
        await this.persist();
        await this.scheduleNextAlarm();
        await this.syncLobby();
        return;
      }

      switch (parsed.type) {
        case "update_rules": {
          engine.updateRules(actorId, parsed.rules ?? {}, now);
          this.broadcastState(now);
          await this.persist();
          await this.syncLobby();
          break;
        }

        case "add_bot": {
          engine.addBot(actorId, parsed.personality, now);
          this.broadcastState(now);
          await this.persist();
          await this.syncLobby();
          break;
        }

        case "remove_bot": {
          engine.removeBot(actorId, parsed.botId, now);
          this.broadcastState(now);
          await this.persist();
          await this.syncLobby();
          break;
        }

        case "toggle_role": {
          engine.toggleRole(actorId, parsed.role, now);
          this.broadcastState(now);
          await this.persist();
          await this.syncLobby();
          break;
        }

        case "kick_player": {
          const kicked = engine.kickPlayer(actorId, parsed.playerId, now);
          delete this.playerAuthUserIds[kicked.id];
          delete this.playerReconnectTokens[kicked.id];
          for (const targetWs of this.ctx.getWebSockets()) {
            const targetAtt = targetWs.deserializeAttachment() as SocketAttachment | null;
            if (targetAtt?.playerId === kicked.id) {
              this.sendTo(targetWs, {
                type: "error",
                message: "You were removed by the host",
                code: "KICKED",
              });
              targetWs.serializeAttachment({ ...targetAtt, playerId: null } satisfies SocketAttachment);
              try {
                targetWs.close(4001, "Kicked by host");
              } catch {
                // ignore
              }
            }
          }
          this.broadcastState(now);
          await this.persist();
          await this.syncLobby();
          break;
        }

        case "start_game": {
          engine.startGame(actorId, now);
          this.beginMatchTracking();
          this.planBotActionsIfNeeded(now);
          this.broadcastSfx("round_start", { roundNumber: engine.roundNumber });
          this.broadcastState(now);
          await this.persist();
          await this.scheduleNextAlarm();
          await this.syncLobby();
          break;
        }

        case "cursor_tell": {
          const tell = engine.setCursorTell(actorId, parsed.side, parsed.letter, now);
          if (tell) {
            this.broadcastRaw({ type: "tell", tell });
          }
          break;
        }

        case "submit_letter": {
          const result = engine.submitLetter(actorId, parsed.side, parsed.letter, now);
          if (result.resolved) {
            this.botSchedule = [];
            this.emitResolutionSfx(result.resolved);
            await this.recordMatchStatsIfNeeded(now);
          } else {
            this.planBotActionsIfNeeded(now);
            this.broadcastSfx("letter_lock", {
              side: parsed.side,
              letter: result.move.letter,
              fragment: result.nextFragment,
              fragmentLength: result.nextFragment.length,
            });
          }
          this.broadcastState(now);
          await this.persist();
          await this.scheduleNextAlarm();
          if (result.resolved) {
            await this.syncLobby();
          }
          break;
        }

        case "trigger_challenge": {
          const challenge = engine.triggerChallenge(actorId, now);
          this.planBotActionsIfNeeded(now);
          this.broadcastSfx("challenge_start", {
            challengerId: challenge.challengerId,
            accusedId: challenge.accusedId,
            fragment: challenge.fragment,
          });
          this.broadcastState(now);
          await this.persist();
          await this.scheduleNextAlarm();
          break;
        }

        case "challenge_typing": {
          const sanitized = engine.setChallengeTyping(actorId, parsed.text ?? "");
          if (sanitized !== null) {
            this.broadcastRaw({
              type: "challenge_type",
              typedText: sanitized,
              accusedId: actorId,
            });
          }
          break;
        }

        case "challenge_submit": {
          const outcome = engine.submitChallengeWord(actorId, parsed.word ?? "", now);
          if (outcome.accepted && outcome.resolved) {
            this.botSchedule = [];
            this.emitResolutionSfx(outcome.resolved);
            await this.recordMatchStatsIfNeeded(now);
            this.broadcastState(now);
            await this.persist();
            await this.scheduleNextAlarm();
            await this.syncLobby();
          } else {
            this.broadcastSfx("challenge_reject", {
              reason: outcome.reason,
              word: parsed.word,
            });
            this.broadcastState(now);
            await this.persist();
          }
          break;
        }

        case "challenge_fold": {
          const resolved = engine.foldChallenge(actorId, now);
          this.botSchedule = [];
          this.emitResolutionSfx(resolved);
          await this.recordMatchStatsIfNeeded(now);
          this.broadcastState(now);
          await this.persist();
          await this.scheduleNextAlarm();
          await this.syncLobby();
          break;
        }

        case "ghost_emote": {
          const emote = engine.createGhostEmote(actorId, parsed.emoji, now);
          this.broadcastRaw({ type: "emote", emote });
          break;
        }

        case "toggle_replay_pause": {
          engine.toggleReplayPause(actorId, now);
          this.broadcastState(now);
          await this.persist();
          await this.scheduleNextAlarm();
          break;
        }

        case "next_round_now": {
          const advanced = engine.nextRoundNow(actorId, now);
          if (advanced) {
            this.planBotActionsIfNeeded(now);
            this.broadcastSfx("round_start", { roundNumber: engine.roundNumber });
          } else {
            await this.recordMatchStatsIfNeeded(now);
          }
          this.broadcastState(now);
          await this.persist();
          await this.scheduleNextAlarm();
          await this.syncLobby();
          break;
        }

        case "return_to_lobby": {
          engine.returnToLobby(actorId, now);
          this.prunePlayerMaps();
          this.broadcastState(now);
          await this.persist();
          await this.syncLobby();
          break;
        }

        case "play_again": {
          engine.playAgain(actorId, now);
          this.beginMatchTracking();
          this.planBotActionsIfNeeded(now);
          this.broadcastSfx("round_start", { roundNumber: engine.roundNumber });
          this.broadcastState(now);
          await this.persist();
          await this.scheduleNextAlarm();
          await this.syncLobby();
          break;
        }
      }
    } catch (err) {
      if (err instanceof EngineError) {
        this.sendTo(ws, { type: "error", message: err.message, code: err.code });
      } else {
        this.sendTo(ws, { type: "error", message: "Unexpected room error", code: "INTERNAL_ERROR" });
      }
    }
  }

  private async handleSocketDisconnect(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att?.playerId) return;

    // If the same playerId is still attached to another live socket, do not disconnect them
    for (const other of this.ctx.getWebSockets()) {
      if (other === ws) continue;
      const otherAtt = other.deserializeAttachment() as SocketAttachment | null;
      if (otherAtt?.playerId === att.playerId) {
        return;
      }
    }

    const engine = await this.ensureLoaded();
    const now = Date.now();
    const res = engine.disconnectPlayer(att.playerId, now, true);
    if (res.removed) {
      delete this.playerAuthUserIds[att.playerId];
      delete this.playerReconnectTokens[att.playerId];
    }
    this.updateIdleCleanupTimer(now);
    if (res.changed) {
      this.broadcastState(now, att.connId);
      await this.persist();
      await this.scheduleNextAlarm();
      await this.syncLobby();
    } else if (this.idleCleanupAt !== null) {
      await this.persist();
      await this.scheduleNextAlarm();
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleSocketDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleSocketDisconnect(ws);
  }

  async alarm(): Promise<void> {
    const engine = await this.ensureLoaded();
    const now = Date.now();
    if (!this.initialized) {
      await this.ctx.storage.deleteAlarm();
      return;
    }

    if (
      this.idleCleanupAt !== null &&
      now >= this.idleCleanupAt &&
      engine.getConnectedHumanCount() === 0
    ) {
      await this.purgeIdleRoom();
      return;
    }

    let stateChanged = false;
    let lobbySyncNeeded = false;

    const expired = engine.resolveExpiredTurn(now);
    if (expired) {
      this.botSchedule = [];
      stateChanged = true;
      lobbySyncNeeded = true;
      this.emitResolutionSfx(expired);
    }

    // Execute any due bot actions.
    while (this.botSchedule.length > 0 && this.botSchedule[0].at <= now + 35) {
      const action = this.botSchedule.shift()!;

      try {
        if (action.kind === "tell") {
          if (
            engine.phase === "playing" &&
            engine.roundNumber === action.roundNumber &&
            engine.currentMoves.length === action.moveCount &&
            engine.activePlayerId === action.botId
          ) {
            const tell = engine.setCursorTell(action.botId, action.side, action.letter, now);
            if (tell) {
              this.broadcastRaw({ type: "tell", tell });
            }
          }
          continue;
        }

        if (action.kind === "play") {
          if (
            engine.phase === "playing" &&
            engine.roundNumber === action.roundNumber &&
            engine.currentMoves.length === action.moveCount &&
            engine.activePlayerId === action.botId
          ) {
            const result = engine.submitLetter(action.botId, action.side, action.letter, now);
            stateChanged = true;
            if (result.resolved) {
              this.botSchedule = [];
              this.emitResolutionSfx(result.resolved);
              lobbySyncNeeded = true;
            } else {
              this.broadcastSfx("letter_lock", {
                side: action.side,
                letter: result.move.letter,
                fragment: result.nextFragment,
                fragmentLength: result.nextFragment.length,
              });
              this.planBotActionsIfNeeded(now);
            }
            break;
          }
          continue;
        }

        if (action.kind === "challenge") {
          if (
            engine.phase === "playing" &&
            engine.roundNumber === action.roundNumber &&
            engine.currentMoves.length === action.moveCount &&
            engine.activePlayerId === action.botId
          ) {
            const challenge = engine.triggerChallenge(action.botId, now);
            stateChanged = true;
            this.broadcastSfx("challenge_start", {
              challengerId: challenge.challengerId,
              accusedId: challenge.accusedId,
              fragment: challenge.fragment,
            });
            this.planBotActionsIfNeeded(now);
            break;
          }
          continue;
        }

        if (action.kind === "challenge_type") {
          if (
            engine.phase === "challenge" &&
            engine.challenge &&
            engine.roundNumber === action.roundNumber &&
            engine.challenge.startedAt === action.challengeStartedAt &&
            engine.challenge.accusedId === action.botId
          ) {
            const sanitized = engine.setChallengeTyping(action.botId, action.typedText);
            if (sanitized !== null) {
              this.broadcastRaw({
                type: "challenge_type",
                typedText: sanitized,
                accusedId: action.botId,
              });
            }
          }
          continue;
        }

        if (action.kind === "challenge_submit") {
          if (
            engine.phase === "challenge" &&
            engine.challenge &&
            engine.roundNumber === action.roundNumber &&
            engine.challenge.startedAt === action.challengeStartedAt &&
            engine.challenge.accusedId === action.botId
          ) {
            const outcome = engine.submitChallengeWord(action.botId, action.word, now);
            stateChanged = true;
            if (outcome.accepted && outcome.resolved) {
              this.botSchedule = [];
              this.emitResolutionSfx(outcome.resolved);
              lobbySyncNeeded = true;
              break;
            } else {
              this.broadcastSfx("challenge_reject", {
                reason: outcome.reason,
                word: action.word,
              });
            }
          }
          continue;
        }

        if (action.kind === "challenge_fold") {
          if (
            engine.phase === "challenge" &&
            engine.challenge &&
            engine.roundNumber === action.roundNumber &&
            engine.challenge.startedAt === action.challengeStartedAt &&
            engine.challenge.accusedId === action.botId
          ) {
            const resolved = engine.foldChallenge(action.botId, now);
            this.botSchedule = [];
            stateChanged = true;
            lobbySyncNeeded = true;
            this.emitResolutionSfx(resolved);
            break;
          }
          continue;
        }
      } catch {
        // Ignore stale or race-invalidated bot actions
      }
    }

    if (
      engine.phase === "round_result" &&
      engine.roundResult &&
      !engine.roundResult.paused &&
      engine.roundResult.nextRoundAt !== null &&
      now >= engine.roundResult.nextRoundAt
    ) {
      const advanced = engine.advanceToNextRound(now);
      stateChanged = true;
      lobbySyncNeeded = true;
      if (advanced) {
        this.planBotActionsIfNeeded(now);
        this.broadcastSfx("round_start", { roundNumber: engine.roundNumber });
      }
    }

    if (stateChanged) {
      await this.recordMatchStatsIfNeeded(now);
      this.broadcastState(now);
    }

    await this.persist();
    await this.scheduleNextAlarm();

    if (lobbySyncNeeded) {
      await this.syncLobby();
    }
  }
}
