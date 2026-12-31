export type RoomVisibility = "public" | "private";
export type StrikeWordOption = "GHO" | "GHOST" | "GHOSTED";
export type MinWordLengthOption = 4 | 5;

export interface RoomRules {
  visibility: RoomVisibility;
  maxPlayers: number;
  turnSeconds: number;
  challengeSeconds: number;
  strikeWord: StrikeWordOption;
  minWordLength: MinWordLengthOption;
}

export const DEFAULT_ROOM_RULES: RoomRules = {
  visibility: "public",
  maxPlayers: 8,
  turnSeconds: 6,
  challengeSeconds: 8,
  strikeWord: "GHO",
  minWordLength: 4,
};

export type PlayerRole = "player" | "spectator";
export type PlayerStatus = "alive" | "ghost" | "spectating";
export type BotPersonality = "bluffer" | "shark" | "chaos" | "tactician";
export type Side = "left" | "right";
export type GamePhase = "lobby" | "playing" | "challenge" | "round_result" | "game_over";

export interface PlayerStats {
  lettersPlayed: number;
  challengesWon: number;
  challengesLost: number;
  bluffsSurvived: number;
  wordsCompleted: number;
}

export interface PlayerState {
  id: string;
  name: string;
  accentColor: string;
  isHost: boolean;
  isBot: boolean;
  botPersonality?: BotPersonality;
  botTagline?: string;
  role: PlayerRole;
  status: PlayerStatus;
  strikes: number;
  connected: boolean;
  stats: PlayerStats;
}

export interface CursorTell {
  playerId: string;
  side: Side;
  letter: string | null;
  updatedAt: number;
}

export interface MoveRecord {
  step: number;
  playerId: string;
  playerName: string;
  side: Side;
  letter: string;
  fragmentAfter: string;
  timestamp: number;
  matchingWordCount?: number;
  wasBluffStart?: boolean;
}

export type ChallengeRejectionReason = "too_short" | "missing_fragment" | "not_in_dictionary";

export interface ChallengeState {
  challengerId: string;
  challengerName: string;
  accusedId: string;
  accusedName: string;
  fragment: string;
  typedText: string;
  startedAt: number;
  deadlineAt: number;
  lastRejection: {
    word: string;
    reason: ChallengeRejectionReason;
    at: number;
  } | null;
}

export type RoundOutcomeReason =
  | "completed_word"
  | "timeout"
  | "challenge_bluff_caught"
  | "challenge_bluff_folded"
  | "challenge_proven_real";

export interface ExplorerWord {
  word: string;
  isCommon: boolean;
}

export interface RoundResult {
  roundNumber: number;
  reason: RoundOutcomeReason;
  finalFragment: string;
  triggerWord?: string;
  strikePlayerId: string;
  strikePlayerName: string;
  strikeLetterEarned: string;
  newStrikeCount: number;
  maxStrikes: number;
  becameGhost: boolean;
  challengerName?: string;
  accusedName?: string;
  replay: MoveRecord[];
  explorerFragment: string;
  explorerWords: ExplorerWord[];
  totalMatchingWords: number;
  nextRoundAt: number | null;
  paused: boolean;
}

export interface SpectralIntel {
  fragment: string;
  matchingWordCount: number;
  historyCounts: number[];
  sampleWords: string[];
  isDeadEnd: boolean;
}

export interface GhostEmote {
  id: string;
  senderId: string;
  senderName: string;
  emoji: string;
  label: string;
  x: number;
  sentAt: number;
}

export const EMOTE_COOLDOWN_MS = 1200;

export const GHOST_EMOTE_OPTIONS = [
  { emoji: "💀", label: "BLUFF!" },
  { emoji: "👻", label: "SPOOKY" },
  { emoji: "🧢", label: "CAP" },
  { emoji: "👀", label: "SUS" },
  { emoji: "🔥", label: "COOKING" },
  { emoji: "😱", label: "TRAP!" },
] as const;

export interface RoomSnapshot {
  roomCode: string;
  phase: GamePhase;
  rules: RoomRules;
  players: PlayerState[];
  roundNumber: number;
  fragment: string;
  turnOrder: string[];
  activePlayerId: string | null;
  lastMoverId: string | null;
  turnStartedAt: number | null;
  turnDeadlineAt: number | null;
  cursorTell: CursorTell | null;
  currentMoves: MoveRecord[];
  challenge: ChallengeState | null;
  roundResult: RoundResult | null;
  winnerId: string | null;
  spectralIntel: SpectralIntel | null;
  serverNow: number;
}

export interface PublicRoomSummary {
  roomCode: string;
  hostName: string;
  playerCount: number;
  botCount: number;
  spectatorCount: number;
  maxPlayers: number;
  phase: GamePhase;
  rules: RoomRules;
  updatedAt: number;
}

export type SfxEventType =
  | "letter_lock"
  | "word_completed"
  | "challenge_start"
  | "challenge_reject"
  | "challenge_win_bluffer"
  | "challenge_win_challenger"
  | "timeout"
  | "ghost_transform"
  | "round_start"
  | "game_over"
  | "player_join";

export type ClientMessage =
  | { type: "join"; name: string; playerId?: string; reconnectToken?: string; asSpectator?: boolean }
  | { type: "update_rules"; rules: Partial<RoomRules> }
  | { type: "add_bot"; personality?: BotPersonality }
  | { type: "remove_bot"; botId: string }
  | { type: "toggle_role"; role: PlayerRole }
  | { type: "kick_player"; playerId: string }
  | { type: "start_game" }
  | { type: "cursor_tell"; side: Side; letter: string | null }
  | { type: "submit_letter"; side: Side; letter: string }
  | { type: "trigger_challenge" }
  | { type: "challenge_typing"; text: string }
  | { type: "challenge_submit"; word: string }
  | { type: "challenge_fold" }
  | { type: "ghost_emote"; emoji: string }
  | { type: "toggle_replay_pause" }
  | { type: "next_round_now" }
  | { type: "play_again" }
  | { type: "return_to_lobby" }
  | { type: "ping"; clientTime: number };

export type ServerMessage =
  | { type: "welcome"; playerId: string; reconnectToken: string; snapshot: RoomSnapshot }
  | { type: "state"; snapshot: RoomSnapshot }
  | { type: "tell"; tell: CursorTell | null }
  | { type: "challenge_type"; typedText: string; accusedId: string }
  | { type: "emote"; emote: GhostEmote }
  | { type: "sfx_event"; event: SfxEventType; payload?: Record<string, unknown> }
  | { type: "error"; message: string; code?: string }
  | { type: "pong"; clientTime: number; serverNow: number };

export const PLAYER_ACCENT_PALETTE = [
  "#22f2d8",
  "#a3ff12",
  "#ff6b9d",
  "#ffb800",
  "#60a5fa",
  "#c084fc",
  "#fb923c",
  "#34d399",
] as const;

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRoomCode(length = 5): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return out;
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

export function sanitizePlayerName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : "GhostPlayer";
}

export function clampRules(input: Partial<RoomRules>, base: RoomRules = DEFAULT_ROOM_RULES): RoomRules {
  const visibility: RoomVisibility = input.visibility === "private" ? "private" : input.visibility === "public" ? "public" : base.visibility;
  const maxPlayers = Math.max(2, Math.min(8, Math.round(input.maxPlayers ?? base.maxPlayers)));
  const validTurnSeconds = [4, 6, 8, 10, 12];
  const turnSeconds = validTurnSeconds.includes(input.turnSeconds ?? -1) ? (input.turnSeconds as number) : base.turnSeconds;
  const validChallengeSeconds = [6, 8, 10, 12];
  const challengeSeconds = validChallengeSeconds.includes(input.challengeSeconds ?? -1)
    ? (input.challengeSeconds as number)
    : base.challengeSeconds;
  const strikeWord: StrikeWordOption =
    input.strikeWord === "GHO" || input.strikeWord === "GHOST" || input.strikeWord === "GHOSTED"
      ? input.strikeWord
      : base.strikeWord;
  const minWordLength: MinWordLengthOption =
    input.minWordLength === 4 || input.minWordLength === 5 ? input.minWordLength : base.minWordLength;

  return {
    visibility,
    maxPlayers,
    turnSeconds,
    challengeSeconds,
    strikeWord,
    minWordLength,
  };
}
