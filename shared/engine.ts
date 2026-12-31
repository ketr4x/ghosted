import { pickBotPersona } from "./bot";
import type { DictionaryEngine } from "./dictionary";
import {
  clampRules,
  DEFAULT_ROOM_RULES,
  EMOTE_COOLDOWN_MS,
  GHOST_EMOTE_OPTIONS,
  PLAYER_ACCENT_PALETTE,
  sanitizePlayerName,
  type BotPersonality,
  type ChallengeRejectionReason,
  type ChallengeState,
  type CursorTell,
  type GamePhase,
  type GhostEmote,
  type MoveRecord,
  type PlayerRole,
  type PlayerState,
  type PlayerStats,
  type PublicRoomSummary,
  type RoomRules,
  type RoomSnapshot,
  type RoundOutcomeReason,
  type RoundResult,
  type Side,
  type SpectralIntel,
} from "./protocol";

const ROUND_RESULT_DELAY_MS = 8000;
const ROUND_RESUME_DELAY_MS = 5000;

export interface SerializedEngineState {
  roomCode: string;
  phase: GamePhase;
  rules: RoomRules;
  players: PlayerState[];
  roundNumber: number;
  fragment: string;
  turnOrder: string[];
  activePlayerId: string | null;
  lastMoverId: string | null;
  lastRoundStrikePlayerId: string | null;
  turnStartedAt: number | null;
  turnDeadlineAt: number | null;
  cursorTell: CursorTell | null;
  currentMoves: MoveRecord[];
  challenge: ChallengeState | null;
  roundResult: RoundResult | null;
  winnerId: string | null;
  lastEmoteAtByPlayer: Record<string, number>;
  createdAt: number;
  updatedAt: number;
}

export interface RoundResolutionSummary {
  result: RoundResult;
  becameGhost: boolean;
  gameOver: boolean;
}

export interface SubmitLetterResult {
  ok: true;
  nextFragment: string;
  move: MoveRecord;
  resolved?: RoundResolutionSummary;
}

export interface ChallengeSubmitResult {
  accepted: boolean;
  normalized?: string;
  reason?: ChallengeRejectionReason;
  resolved?: RoundResolutionSummary;
}

export class EngineError extends Error {
  readonly code: string;
  constructor(message: string, code = "INVALID_ACTION") {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}

function createEmptyStats(): PlayerStats {
  return {
    lettersPlayed: 0,
    challengesWon: 0,
    challengesLost: 0,
    bluffsSurvived: 0,
    wordsCompleted: 0,
  };
}

function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36).slice(-4);
  return `${prefix}_${time}${rand}`;
}

function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class GameEngine {
  readonly dict: DictionaryEngine;
  roomCode: string;
  phase: GamePhase = "lobby";
  rules: RoomRules;
  players: PlayerState[] = [];
  roundNumber = 0;
  fragment = "";
  turnOrder: string[] = [];
  activePlayerId: string | null = null;
  lastMoverId: string | null = null;
  lastRoundStrikePlayerId: string | null = null;
  turnStartedAt: number | null = null;
  turnDeadlineAt: number | null = null;
  cursorTell: CursorTell | null = null;
  currentMoves: MoveRecord[] = [];
  challenge: ChallengeState | null = null;
  roundResult: RoundResult | null = null;
  winnerId: string | null = null;
  lastEmoteAtByPlayer: Record<string, number> = {};
  createdAt: number;
  updatedAt: number;

  constructor(
    roomCode: string,
    dict: DictionaryEngine,
    initialRules?: Partial<RoomRules>,
    now: number = Date.now()
  ) {
    this.roomCode = roomCode;
    this.dict = dict;
    this.rules = clampRules(initialRules ?? {}, DEFAULT_ROOM_RULES);
    this.createdAt = now;
    this.updatedAt = now;
  }

  serialize(): SerializedEngineState {
    return {
      roomCode: this.roomCode,
      phase: this.phase,
      rules: { ...this.rules },
      players: this.players.map((p) => ({ ...p, stats: { ...p.stats } })),
      roundNumber: this.roundNumber,
      fragment: this.fragment,
      turnOrder: [...this.turnOrder],
      activePlayerId: this.activePlayerId,
      lastMoverId: this.lastMoverId,
      lastRoundStrikePlayerId: this.lastRoundStrikePlayerId,
      turnStartedAt: this.turnStartedAt,
      turnDeadlineAt: this.turnDeadlineAt,
      cursorTell: this.cursorTell ? { ...this.cursorTell } : null,
      currentMoves: this.currentMoves.map((m) => ({ ...m })),
      challenge: this.challenge
        ? {
            ...this.challenge,
            lastRejection: this.challenge.lastRejection ? { ...this.challenge.lastRejection } : null,
          }
        : null,
      roundResult: this.roundResult
        ? {
            ...this.roundResult,
            replay: this.roundResult.replay.map((m) => ({ ...m })),
            explorerWords: this.roundResult.explorerWords.map((w) => ({ ...w })),
          }
        : null,
      winnerId: this.winnerId,
      lastEmoteAtByPlayer: { ...this.lastEmoteAtByPlayer },
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }

  static hydrate(state: SerializedEngineState, dict: DictionaryEngine): GameEngine {
    const engine = new GameEngine(state.roomCode, dict, state.rules, state.createdAt);
    engine.phase = state.phase;
    engine.players = state.players.map((p) => ({ ...p, stats: { ...p.stats } }));
    engine.roundNumber = state.roundNumber;
    engine.fragment = state.fragment;
    engine.turnOrder = [...state.turnOrder];
    engine.activePlayerId = state.activePlayerId;
    engine.lastMoverId = state.lastMoverId;
    engine.lastRoundStrikePlayerId = state.lastRoundStrikePlayerId;
    engine.turnStartedAt = state.turnStartedAt;
    engine.turnDeadlineAt = state.turnDeadlineAt;
    engine.cursorTell = state.cursorTell ? { ...state.cursorTell } : null;
    engine.currentMoves = state.currentMoves.map((m) => ({ ...m }));
    engine.challenge = state.challenge
      ? {
          ...state.challenge,
          lastRejection: state.challenge.lastRejection ? { ...state.challenge.lastRejection } : null,
        }
      : null;
    engine.roundResult = state.roundResult
      ? {
          ...state.roundResult,
          replay: state.roundResult.replay.map((m) => ({ ...m })),
          explorerWords: state.roundResult.explorerWords.map((w) => ({ ...w })),
        }
      : null;
    engine.winnerId = state.winnerId;
    engine.lastEmoteAtByPlayer = { ...(state.lastEmoteAtByPlayer ?? {}) };
    engine.createdAt = state.createdAt;
    engine.updatedAt = state.updatedAt;
    return engine;
  }

  private pickAccentColor(): string {
    const counts = new Map<string, number>();
    for (const color of PLAYER_ACCENT_PALETTE) {
      counts.set(color, 0);
    }
    for (const p of this.players) {
      counts.set(p.accentColor, (counts.get(p.accentColor) ?? 0) + 1);
    }
    let best: string = PLAYER_ACCENT_PALETTE[0];
    let minCount = Infinity;
    for (const color of PLAYER_ACCENT_PALETTE) {
      const c = counts.get(color) ?? 0;
      if (c < minCount) {
        minCount = c;
        best = color;
      }
    }
    return best;
  }

  private getActivePlayerCount(): number {
    return this.players.filter((p) => p.role === "player").length;
  }

  getConnectedHumanCount(): number {
    return this.players.filter((p) => !p.isBot && p.connected).length;
  }

  getPlayer(playerId: string | null | undefined): PlayerState | undefined {
    if (!playerId) return undefined;
    return this.players.find((p) => p.id === playerId);
  }

  private requireHost(actorId: string): PlayerState {
    const actor = this.getPlayer(actorId);
    if (!actor) throw new EngineError("Player not found", "PLAYER_NOT_FOUND");
    if (!actor.isHost) throw new EngineError("Only the room host can do that", "NOT_HOST");
    return actor;
  }

  private ensureHostAssigned(): string | undefined {
    const currentHost = this.players.find((p) => p.isHost && !p.isBot && p.connected);
    if (currentHost) return undefined;

    for (const p of this.players) {
      p.isHost = false;
    }

    const nextHost =
      this.players.find((p) => !p.isBot && p.connected && p.role === "player") ??
      this.players.find((p) => !p.isBot && p.connected);

    if (nextHost) {
      nextHost.isHost = true;
      return nextHost.id;
    }
    return undefined;
  }

  addOrReconnectPlayer(opts: {
    name: string;
    playerId?: string;
    asSpectator?: boolean;
    now?: number;
  }): { player: PlayerState; isNew: boolean; reconnected: boolean } {
    const now = opts.now ?? Date.now();
    const cleanName = sanitizePlayerName(opts.name);

    if (opts.playerId) {
      const existing = this.players.find((p) => p.id === opts.playerId && !p.isBot);
      if (existing) {
        existing.connected = true;
        if (this.phase === "lobby" && opts.name.trim().length > 0) {
          existing.name = cleanName;
        }
        this.ensureHostAssigned();
        this.updatedAt = now;
        return { player: existing, isNew: false, reconnected: true };
      }
    }

    const full = this.getActivePlayerCount() >= this.rules.maxPlayers;
    const shouldSpectate = Boolean(opts.asSpectator) || this.phase !== "lobby" || full;
    const role: PlayerRole = shouldSpectate ? "spectator" : "player";
    const status = shouldSpectate ? "spectating" : "alive";

    const player: PlayerState = {
      id: opts.playerId && !this.players.some((p) => p.id === opts.playerId) ? opts.playerId : createId("p"),
      name: cleanName,
      accentColor: this.pickAccentColor(),
      isHost: false,
      isBot: false,
      role,
      status,
      strikes: 0,
      connected: true,
      stats: createEmptyStats(),
    };

    this.players.push(player);
    this.ensureHostAssigned();
    this.updatedAt = now;
    return { player, isNew: true, reconnected: false };
  }

  disconnectPlayer(
    playerId: string,
    now: number = Date.now(),
    removeIfLobby = false
  ): { changed: boolean; removed: boolean; hostTransferredTo?: string } {
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return { changed: false, removed: false };
    const player = this.players[idx];
    if (player.isBot) return { changed: false, removed: false };

    let removed = false;
    if (removeIfLobby && this.phase === "lobby") {
      this.players.splice(idx, 1);
      removed = true;
    } else {
      player.connected = false;
    }

    const hostTransferredTo = this.ensureHostAssigned();
    this.updatedAt = now;
    return { changed: true, removed, hostTransferredTo };
  }

  kickPlayer(actorId: string, targetId: string, now: number = Date.now()): PlayerState {
    this.requireHost(actorId);
    if (actorId === targetId) {
      throw new EngineError("You cannot kick yourself", "CANNOT_KICK_SELF");
    }
    const idx = this.players.findIndex((p) => p.id === targetId);
    if (idx === -1) throw new EngineError("Player not found", "PLAYER_NOT_FOUND");
    const target = this.players[idx];

    if (this.phase !== "lobby" && target.role === "player") {
      throw new EngineError("Cannot kick active players mid-match", "GAME_IN_PROGRESS");
    }

    this.players.splice(idx, 1);
    this.ensureHostAssigned();
    this.updatedAt = now;
    return target;
  }

  updateRules(actorId: string, patch: Partial<RoomRules>, now: number = Date.now()): RoomRules {
    this.requireHost(actorId);
    if (this.phase !== "lobby") {
      throw new EngineError("Rules can only be changed in the lobby", "NOT_IN_LOBBY");
    }
    this.rules = clampRules(patch, this.rules);

    // If maxPlayers shrank below current active player count, remove extra bots first, then demote non-hosts to spectators
    while (this.getActivePlayerCount() > this.rules.maxPlayers) {
      const botIdx = [...this.players].reverse().findIndex((p) => p.isBot && p.role === "player");
      if (botIdx !== -1) {
        const realIdx = this.players.length - 1 - botIdx;
        this.players.splice(realIdx, 1);
        continue;
      }
      const nonHost = [...this.players].reverse().find((p) => !p.isHost && p.role === "player");
      if (nonHost) {
        nonHost.role = "spectator";
        nonHost.status = "spectating";
        continue;
      }
      break;
    }

    this.updatedAt = now;
    return { ...this.rules };
  }

  addBot(actorId: string, personality?: BotPersonality, now: number = Date.now()): PlayerState {
    this.requireHost(actorId);
    if (this.phase !== "lobby") {
      throw new EngineError("Bots can only be added in the lobby", "NOT_IN_LOBBY");
    }
    if (this.getActivePlayerCount() >= this.rules.maxPlayers) {
      throw new EngineError("Room is full", "ROOM_FULL");
    }
    const bot = this.createBotPlayer(personality);
    this.players.push(bot);
    this.updatedAt = now;
    return bot;
  }

  seedBots(count: number, now: number = Date.now()): PlayerState[] {
    if (this.phase !== "lobby") return [];
    const added: PlayerState[] = [];
    // Leave at least 1 slot for a human host if no humans have joined yet
    const hasHumanPlayer = this.players.some((p) => !p.isBot && p.role === "player");
    const maxSeatsForBots = hasHumanPlayer ? this.rules.maxPlayers : Math.max(1, this.rules.maxPlayers - 1);
    const personalities: BotPersonality[] = ["bluffer", "shark", "chaos", "tactician"];

    for (let i = 0; i < count; i++) {
      if (this.getActivePlayerCount() >= maxSeatsForBots) break;
      const preferred = personalities[i % personalities.length];
      const bot = this.createBotPlayer(preferred);
      this.players.push(bot);
      added.push(bot);
    }
    this.updatedAt = now;
    return added;
  }

  private createBotPlayer(personality?: BotPersonality): PlayerState {
    const persona = pickBotPersona(
      this.players.map((p) => p.name),
      personality
    );
    return {
      id: createId("bot"),
      name: persona.name,
      accentColor: this.pickAccentColor(),
      isHost: false,
      isBot: true,
      botPersonality: persona.personality,
      botTagline: persona.tagline,
      role: "player",
      status: "alive",
      strikes: 0,
      connected: true,
      stats: createEmptyStats(),
    };
  }

  removeBot(actorId: string, botId: string, now: number = Date.now()): PlayerState {
    this.requireHost(actorId);
    if (this.phase !== "lobby") {
      throw new EngineError("Bots can only be removed in the lobby", "NOT_IN_LOBBY");
    }
    const idx = this.players.findIndex((p) => p.id === botId && p.isBot);
    if (idx === -1) {
      throw new EngineError("Bot not found", "BOT_NOT_FOUND");
    }
    const [removed] = this.players.splice(idx, 1);
    this.updatedAt = now;
    return removed;
  }

  toggleRole(actorId: string, role: PlayerRole, now: number = Date.now()): PlayerState {
    if (this.phase !== "lobby") {
      throw new EngineError("Roles can only be switched in the lobby", "NOT_IN_LOBBY");
    }
    const player = this.getPlayer(actorId);
    if (!player) throw new EngineError("Player not found", "PLAYER_NOT_FOUND");
    if (player.isBot) throw new EngineError("Bots cannot change role", "INVALID_ACTION");

    if (role === player.role) return player;

    if (role === "player") {
      if (this.getActivePlayerCount() >= this.rules.maxPlayers) {
        throw new EngineError("All player seats are full", "ROOM_FULL");
      }
      player.role = "player";
      player.status = "alive";
    } else {
      player.role = "spectator";
      player.status = "spectating";
    }
    this.updatedAt = now;
    return player;
  }

  startGame(actorId: string, now: number = Date.now(), rng: () => number = Math.random): void {
    this.requireHost(actorId);
    if (this.phase !== "lobby") {
      throw new EngineError("Game has already started", "ALREADY_STARTED");
    }
    this.startFreshMatch(now, rng);
  }

  playAgain(actorId: string, now: number = Date.now(), rng: () => number = Math.random): void {
    this.requireHost(actorId);
    if (this.phase !== "game_over") {
      throw new EngineError("Match is not over yet", "NOT_GAME_OVER");
    }
    this.startFreshMatch(now, rng);
  }

  returnToLobby(actorId: string, now: number = Date.now()): void {
    this.requireHost(actorId);
    if (this.phase !== "game_over") {
      throw new EngineError("Match is not over yet", "NOT_GAME_OVER");
    }
    this.resetPlayers();
    this.phase = "lobby";
    this.turnOrder = [];
    this.roundNumber = 0;
    this.winnerId = null;
    this.lastRoundStrikePlayerId = null;
    this.lastMoverId = null;
    this.fragment = "";
    this.currentMoves = [];
    this.roundResult = null;
    this.updatedAt = now;
  }

  private resetPlayers(): void {
    this.players = this.players.filter((p) => p.connected);
    for (const p of this.players) {
      p.status = p.role === "player" ? "alive" : "spectating";
      p.strikes = 0;
      p.stats = createEmptyStats();
    }
    this.lastEmoteAtByPlayer = {};
  }

  private startFreshMatch(now: number, rng: () => number): void {
    const activePlayers = this.players.filter((p) => p.role === "player" && p.connected);
    if (activePlayers.length < 2) {
      throw new EngineError("Need at least 2 players to start", "NOT_ENOUGH_PLAYERS");
    }

    this.resetPlayers();
    this.turnOrder = shuffleArray(
      activePlayers.map((p) => p.id),
      rng
    );
    this.roundNumber = 1;
    this.winnerId = null;
    this.lastRoundStrikePlayerId = null;
    this.beginRound(this.turnOrder[0], now);
  }

  private beginRound(starterId: string, now: number): void {
    this.phase = "playing";
    this.fragment = "";
    this.currentMoves = [];
    this.cursorTell = null;
    this.challenge = null;
    this.roundResult = null;
    this.lastMoverId = null;
    this.activePlayerId = starterId;
    this.turnStartedAt = now;
    this.turnDeadlineAt = now + this.rules.turnSeconds * 1000;
    this.updatedAt = now;
  }

  private getNextAlivePlayerId(afterPlayerId: string | null): string | null {
    const aliveIds = this.turnOrder.filter((id) => {
      const p = this.getPlayer(id);
      return p !== undefined && p.role === "player" && p.status === "alive";
    });
    if (aliveIds.length === 0) return null;
    if (!afterPlayerId) return aliveIds[0];

    const fullIdx = this.turnOrder.indexOf(afterPlayerId);
    if (fullIdx === -1) return aliveIds[0];

    for (let offset = 1; offset <= this.turnOrder.length; offset++) {
      const candidateId = this.turnOrder[(fullIdx + offset) % this.turnOrder.length];
      const p = this.getPlayer(candidateId);
      if (p && p.role === "player" && p.status === "alive") {
        return candidateId;
      }
    }
    return aliveIds[0];
  }

  setCursorTell(
    playerId: string,
    side: Side,
    letter: string | null,
    now: number = Date.now()
  ): CursorTell | null {
    if (this.phase !== "playing" || playerId !== this.activePlayerId) {
      return null;
    }
    if (side !== "left" && side !== "right") {
      return null;
    }
    let cleanLetter: string | null = null;
    if (letter !== null) {
      const normalized = letter.toLowerCase().trim();
      if (/^[a-z]$/.test(normalized)) {
        cleanLetter = normalized;
      }
    }
    this.cursorTell = {
      playerId,
      side,
      letter: cleanLetter,
      updatedAt: now,
    };
    return this.cursorTell;
  }

  submitLetter(
    playerId: string,
    side: Side,
    rawLetter: string,
    now: number = Date.now()
  ): SubmitLetterResult {
    if (this.phase !== "playing") {
      throw new EngineError("Cannot play a letter right now", "WRONG_PHASE");
    }
    if (playerId !== this.activePlayerId) {
      throw new EngineError("It is not your turn", "NOT_YOUR_TURN");
    }
    if (side !== "left" && side !== "right") {
      throw new EngineError("Side must be left or right", "INVALID_SIDE");
    }
    const letter = rawLetter.toLowerCase().trim();
    if (!/^[a-z]$/.test(letter)) {
      throw new EngineError("Must submit a single letter A-Z", "INVALID_LETTER");
    }

    const player = this.getPlayer(playerId);
    if (!player) throw new EngineError("Player not found", "PLAYER_NOT_FOUND");

    // If the previous player's move was a dead-end bluff and this player chose NOT to challenge,
    // credit the previous player with surviving a bluff!
    if (this.currentMoves.length > 0) {
      const prevMove = this.currentMoves[this.currentMoves.length - 1];
      if ((prevMove.matchingWordCount ?? 1) === 0) {
        const prevPlayer = this.getPlayer(prevMove.playerId);
        if (prevPlayer) {
          prevPlayer.stats.bluffsSurvived++;
        }
      }
    }

    const nextFragment =
      this.fragment.length === 0
        ? letter
        : side === "left"
          ? letter + this.fragment
          : this.fragment + letter;

    const stats = this.dict.getFragmentStats(nextFragment, this.rules.minWordLength, 5);
    const alreadyDeadEnd = this.currentMoves.some((m) => (m.matchingWordCount ?? 1) === 0);
    const wasBluffStart = stats.count === 0 && !alreadyDeadEnd;

    player.stats.lettersPlayed++;

    const move: MoveRecord = {
      step: this.currentMoves.length + 1,
      playerId: player.id,
      playerName: player.name,
      side,
      letter,
      fragmentAfter: nextFragment,
      timestamp: now,
      matchingWordCount: stats.count,
      wasBluffStart,
    };
    this.currentMoves.push(move);
    this.fragment = nextFragment;
    this.cursorTell = null;

    // Check if the player accidentally completed a valid word >= minWordLength
    if (
      nextFragment.length >= this.rules.minWordLength &&
      this.dict.hasWord(nextFragment, this.rules.minWordLength)
    ) {
      player.stats.wordsCompleted++;
      const resolved = this.resolveRound({
        reason: "completed_word",
        strikePlayerId: player.id,
        triggerWord: nextFragment,
        now,
      });
      return { ok: true, nextFragment, move, resolved };
    }

    this.lastMoverId = player.id;
    this.activePlayerId = this.getNextAlivePlayerId(player.id);
    this.turnStartedAt = now;
    this.turnDeadlineAt = now + this.rules.turnSeconds * 1000;
    this.updatedAt = now;

    return { ok: true, nextFragment, move };
  }

  // Check before accepting input too, since an alarm can arrive late.
  resolveExpiredTurn(now: number): RoundResolutionSummary | null {
    if (this.phase === "playing" && this.turnDeadlineAt !== null && now >= this.turnDeadlineAt) {
      return this.handleTurnTimeout(now);
    }
    if (this.phase === "challenge" && this.challenge && now >= this.challenge.deadlineAt) {
      return this.handleChallengeTimeout(now);
    }
    return null;
  }

  handleTurnTimeout(now: number = Date.now()): RoundResolutionSummary | null {
    if (this.phase !== "playing" || !this.activePlayerId) {
      return null;
    }
    return this.resolveRound({
      reason: "timeout",
      strikePlayerId: this.activePlayerId,
      now,
    });
  }

  triggerChallenge(playerId: string, now: number = Date.now()): ChallengeState {
    if (this.phase !== "playing") {
      throw new EngineError("Can only challenge during active play", "WRONG_PHASE");
    }
    if (playerId !== this.activePlayerId) {
      throw new EngineError("Only the active player can call a bluff", "NOT_YOUR_TURN");
    }
    if (this.fragment.length < 1 || !this.lastMoverId || this.lastMoverId === playerId) {
      throw new EngineError("Nothing to challenge yet", "CANNOT_CHALLENGE");
    }

    const challenger = this.getPlayer(playerId);
    const accused = this.getPlayer(this.lastMoverId);
    if (!challenger || !accused) {
      throw new EngineError("Challenge participants not found", "PLAYER_NOT_FOUND");
    }

    this.phase = "challenge";
    this.cursorTell = null;
    this.turnStartedAt = null;
    this.turnDeadlineAt = null;
    this.challenge = {
      challengerId: challenger.id,
      challengerName: challenger.name,
      accusedId: accused.id,
      accusedName: accused.name,
      fragment: this.fragment,
      typedText: "",
      startedAt: now,
      deadlineAt: now + this.rules.challengeSeconds * 1000,
      lastRejection: null,
    };
    this.updatedAt = now;
    return { ...this.challenge };
  }

  setChallengeTyping(playerId: string, text: string): string | null {
    if (this.phase !== "challenge" || !this.challenge || this.challenge.accusedId !== playerId) {
      return null;
    }
    const sanitized = text.toLowerCase().replace(/[^a-z]/g, "").slice(0, 24);
    this.challenge.typedText = sanitized;
    return sanitized;
  }

  submitChallengeWord(
    playerId: string,
    rawWord: string,
    now: number = Date.now()
  ): ChallengeSubmitResult {
    if (this.phase !== "challenge" || !this.challenge) {
      throw new EngineError("No active challenge", "NO_CHALLENGE");
    }
    if (this.challenge.accusedId !== playerId) {
      throw new EngineError("Only the accused player can submit a word", "NOT_ACCUSED");
    }

    const validation = this.dict.validateChallengeWord(
      rawWord,
      this.challenge.fragment,
      this.rules.minWordLength
    );

    if (!validation.valid) {
      const cleaned = rawWord.toLowerCase().replace(/[^a-z]/g, "").slice(0, 24);
      this.challenge.lastRejection = {
        word: cleaned,
        reason: validation.reason,
        at: now,
      };
      this.updatedAt = now;
      return { accepted: false, reason: validation.reason };
    }

    const accused = this.getPlayer(this.challenge.accusedId);
    const challenger = this.getPlayer(this.challenge.challengerId);
    if (accused) accused.stats.challengesWon++;
    if (challenger) challenger.stats.challengesLost++;

    this.challenge.typedText = validation.normalized;
    const { challengerId, challengerName, accusedName } = this.challenge;

    const resolved = this.resolveRound({
      reason: "challenge_proven_real",
      strikePlayerId: challengerId,
      triggerWord: validation.normalized,
      challengerName,
      accusedName,
      now,
    });

    return { accepted: true, normalized: validation.normalized, resolved };
  }

  foldChallenge(playerId: string, now: number = Date.now()): RoundResolutionSummary {
    if (this.phase !== "challenge" || !this.challenge) {
      throw new EngineError("No active challenge", "NO_CHALLENGE");
    }
    if (this.challenge.accusedId !== playerId) {
      throw new EngineError("Only the accused player can fold", "NOT_ACCUSED");
    }

    const accused = this.getPlayer(this.challenge.accusedId);
    const challenger = this.getPlayer(this.challenge.challengerId);
    if (challenger) challenger.stats.challengesWon++;
    if (accused) accused.stats.challengesLost++;

    const { accusedId, challengerName, accusedName } = this.challenge;
    return this.resolveRound({
      reason: "challenge_bluff_folded",
      strikePlayerId: accusedId,
      challengerName,
      accusedName,
      now,
    });
  }

  handleChallengeTimeout(now: number = Date.now()): RoundResolutionSummary | null {
    if (this.phase !== "challenge" || !this.challenge) {
      return null;
    }

    const accused = this.getPlayer(this.challenge.accusedId);
    const challenger = this.getPlayer(this.challenge.challengerId);
    if (challenger) challenger.stats.challengesWon++;
    if (accused) accused.stats.challengesLost++;

    const { accusedId, challengerName, accusedName } = this.challenge;
    return this.resolveRound({
      reason: "challenge_bluff_caught",
      strikePlayerId: accusedId,
      challengerName,
      accusedName,
      now,
    });
  }

  private resolveRound(opts: {
    reason: RoundOutcomeReason;
    strikePlayerId: string;
    triggerWord?: string;
    challengerName?: string;
    accusedName?: string;
    now: number;
  }): RoundResolutionSummary {
    const { reason, strikePlayerId, triggerWord, challengerName, accusedName, now } = opts;
    const strikePlayer = this.getPlayer(strikePlayerId);
    if (!strikePlayer) {
      throw new EngineError("Strike player not found", "PLAYER_NOT_FOUND");
    }

    const maxStrikes = this.rules.strikeWord.length;
    strikePlayer.strikes = Math.min(maxStrikes, strikePlayer.strikes + 1);
    const strikeLetterEarned = this.rules.strikeWord[strikePlayer.strikes - 1] ?? "X";

    let becameGhost = false;
    if (strikePlayer.strikes >= maxStrikes) {
      strikePlayer.status = "ghost";
      becameGhost = true;
    }

    // Determine explorerFragment: the last fragment in the round that STILL had > 0 valid words
    let explorerFragment = this.fragment;
    for (let i = this.currentMoves.length - 1; i >= 0; i--) {
      if ((this.currentMoves[i].matchingWordCount ?? 0) > 0) {
        explorerFragment = this.currentMoves[i].fragmentAfter;
        break;
      }
    }
    const explorer = explorerFragment
      ? this.dict.getExplorerWords(explorerFragment, this.rules.minWordLength, 16)
      : { words: [], totalCount: 0 };

    const replay: MoveRecord[] = this.currentMoves.map((m) => ({ ...m }));
    this.lastRoundStrikePlayerId = strikePlayer.id;

    // Clear active turn / challenge pointers
    this.challenge = null;
    this.cursorTell = null;
    this.turnStartedAt = null;
    this.turnDeadlineAt = null;
    this.activePlayerId = null;

    const alivePlayers = this.players.filter((p) => p.role === "player" && p.status === "alive");
    const gameOver = alivePlayers.length <= 1;

    let nextRoundAt: number | null = null;
    if (gameOver) {
      this.winnerId = alivePlayers[0]?.id ?? null;
      this.phase = "game_over";
    } else {
      this.phase = "round_result";
      nextRoundAt = now + ROUND_RESULT_DELAY_MS;
    }

    const result: RoundResult = {
      roundNumber: this.roundNumber,
      reason,
      finalFragment: this.fragment,
      triggerWord,
      strikePlayerId: strikePlayer.id,
      strikePlayerName: strikePlayer.name,
      strikeLetterEarned,
      newStrikeCount: strikePlayer.strikes,
      maxStrikes,
      becameGhost,
      challengerName,
      accusedName,
      replay,
      explorerFragment,
      explorerWords: explorer.words,
      totalMatchingWords: explorer.totalCount,
      nextRoundAt,
      paused: false,
    };

    this.roundResult = result;
    this.updatedAt = now;
    return { result, becameGhost, gameOver };
  }

  toggleReplayPause(actorId: string, now: number = Date.now()): RoundResult {
    if (this.phase !== "round_result" || !this.roundResult) {
      throw new EngineError("Not on round result screen", "WRONG_PHASE");
    }
    if (!this.getPlayer(actorId)) {
      throw new EngineError("Player not found", "PLAYER_NOT_FOUND");
    }

    this.roundResult.paused = !this.roundResult.paused;
    this.roundResult.nextRoundAt = this.roundResult.paused ? null : now + ROUND_RESUME_DELAY_MS;
    this.updatedAt = now;
    return { ...this.roundResult };
  }

  nextRoundNow(actorId: string, now: number = Date.now()): boolean {
    this.requireHost(actorId);
    return this.advanceToNextRound(now);
  }

  advanceToNextRound(now: number = Date.now()): boolean {
    if (this.phase !== "round_result") {
      return false;
    }
    const alivePlayers = this.players.filter((p) => p.role === "player" && p.status === "alive");
    if (alivePlayers.length <= 1) {
      this.winnerId = alivePlayers[0]?.id ?? null;
      this.phase = "game_over";
      if (this.roundResult) {
        this.roundResult.nextRoundAt = null;
      }
      this.updatedAt = now;
      return false;
    }

    this.roundNumber++;
    const nextStarter =
      this.getNextAlivePlayerId(this.lastRoundStrikePlayerId) ?? alivePlayers[0].id;
    this.beginRound(nextStarter, now);
    return true;
  }

  createGhostEmote(senderId: string, emoji: string, now: number = Date.now()): GhostEmote {
    const sender = this.getPlayer(senderId);
    if (!sender) {
      throw new EngineError("Player not found", "PLAYER_NOT_FOUND");
    }
    if (sender.status !== "ghost" && sender.status !== "spectating") {
      throw new EngineError("Only ghosts and spectators can send spectral emotes", "NOT_SPECTRAL");
    }

    const lastSent = this.lastEmoteAtByPlayer[senderId] ?? 0;
    if (now - lastSent < EMOTE_COOLDOWN_MS) {
      throw new EngineError("Emote cooldown active", "RATE_LIMITED");
    }

    const option =
      GHOST_EMOTE_OPTIONS.find((opt) => opt.emoji === emoji) ?? GHOST_EMOTE_OPTIONS[0];

    this.lastEmoteAtByPlayer[senderId] = now;
    return {
      id: createId("em"),
      senderId: sender.id,
      senderName: sender.name,
      emoji: option.emoji,
      label: option.label,
      x: Math.round((12 + Math.random() * 76) * 10) / 10,
      sentAt: now,
    };
  }

  private buildSpectralIntel(): SpectralIntel {
    const historyCounts = this.currentMoves.map((m) => m.matchingWordCount ?? 0);
    if (!this.fragment) {
      return {
        fragment: "",
        matchingWordCount: this.dict.words.length,
        historyCounts,
        sampleWords: [],
        isDeadEnd: false,
      };
    }
    const stats = this.dict.getFragmentStats(this.fragment, this.rules.minWordLength, 5);
    return {
      fragment: this.fragment,
      matchingWordCount: stats.count,
      historyCounts,
      sampleWords: stats.sampleWords,
      isDeadEnd: stats.count === 0,
    };
  }

  getSnapshotFor(viewerId: string | null, now: number = Date.now()): RoomSnapshot {
    const viewer = this.getPlayer(viewerId);
    const isPostRound = this.phase === "round_result" || this.phase === "game_over";
    const isSpectralViewer =
      viewer !== undefined && (viewer.status === "ghost" || viewer.status === "spectating");

    const canSeeIntel =
      this.phase !== "lobby" && (isPostRound || isSpectralViewer);

    const spectralIntel: SpectralIntel | null = canSeeIntel ? this.buildSpectralIntel() : null;

    const currentMoves: MoveRecord[] = this.currentMoves.map((m) =>
      canSeeIntel
        ? { ...m }
        : {
            step: m.step,
            playerId: m.playerId,
            playerName: m.playerName,
            side: m.side,
            letter: m.letter,
            fragmentAfter: m.fragmentAfter,
            timestamp: m.timestamp,
          }
    );

    return {
      roomCode: this.roomCode,
      phase: this.phase,
      rules: { ...this.rules },
      players: this.players.map((p) => ({ ...p, stats: { ...p.stats } })),
      roundNumber: this.roundNumber,
      fragment: this.fragment,
      turnOrder: [...this.turnOrder],
      activePlayerId: this.activePlayerId,
      lastMoverId: this.lastMoverId,
      turnStartedAt: this.turnStartedAt,
      turnDeadlineAt: this.turnDeadlineAt,
      cursorTell: this.cursorTell ? { ...this.cursorTell } : null,
      currentMoves,
      challenge: this.challenge
        ? {
            ...this.challenge,
            lastRejection: this.challenge.lastRejection
              ? { ...this.challenge.lastRejection }
              : null,
          }
        : null,
      roundResult: this.roundResult
        ? {
            ...this.roundResult,
            replay: this.roundResult.replay.map((m) => ({ ...m })),
            explorerWords: this.roundResult.explorerWords.map((w) => ({ ...w })),
          }
        : null,
      winnerId: this.winnerId,
      spectralIntel,
      serverNow: now,
    };
  }

  getPublicSummary(now: number = Date.now()): PublicRoomSummary {
    const host =
      this.players.find((p) => p.isHost) ??
      this.players.find((p) => !p.isBot) ??
      this.players[0];

    return {
      roomCode: this.roomCode,
      hostName: host?.name ?? "Host",
      playerCount: this.players.filter((p) => p.role === "player").length,
      botCount: this.players.filter((p) => p.isBot).length,
      spectatorCount: this.players.filter((p) => p.role === "spectator").length,
      maxPlayers: this.rules.maxPlayers,
      phase: this.phase,
      rules: { ...this.rules },
      updatedAt: now,
    };
  }
}
