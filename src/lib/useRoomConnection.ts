import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BotPersonality,
  ClientMessage,
  GhostEmote,
  PlayerRole,
  RoomRules,
  RoomSnapshot,
  ServerMessage,
  SfxEventType,
  Side,
} from "@shared/protocol";
import { sfx } from "@src/lib/sfx";

export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";

export interface UseRoomConnectionOptions {
  roomCode: string | null;
  playerName: string;
  asSpectator?: boolean;
  enabled?: boolean;
}

export interface RoomConnectionApi {
  status: ConnectionStatus;
  playerId: string | null;
  snapshot: RoomSnapshot | null;
  activeEmotes: GhostEmote[];
  errorToast: string | null;
  roomEnded: string | null;
  clockOffsetMs: number;
  getSyncedNow: () => number;
  dismissError: () => void;
  send: (msg: ClientMessage) => void;
  sendCursorTell: (side: Side, letter: string | null) => void;
  submitLetter: (side: Side, letter: string) => void;
  triggerChallenge: () => void;
  sendChallengeTyping: (text: string) => void;
  submitChallengeWord: (word: string) => void;
  foldChallenge: () => void;
  sendGhostEmote: (emoji: string) => void;
  updateRules: (rules: Partial<RoomRules>) => void;
  addBot: (personality?: BotPersonality) => void;
  removeBot: (botId: string) => void;
  toggleRole: (role: PlayerRole) => void;
  kickPlayer: (playerId: string) => void;
  startGame: () => void;
  toggleReplayPause: () => void;
  nextRoundNow: () => void;
  playAgain: () => void;
  returnToLobby: () => void;
}

interface StoredRoomSession {
  playerId: string;
  reconnectToken?: string;
}

function storageKeyForRoom(roomCode: string): string {
  return `ghosted_pid_${roomCode.toUpperCase()}`;
}

function readStoredRoomSession(roomCode: string): StoredRoomSession | undefined {
  try {
    const raw = window.sessionStorage.getItem(storageKeyForRoom(roomCode));
    if (!raw) return undefined;
    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw) as Partial<StoredRoomSession>;
      if (typeof parsed.playerId === "string" && parsed.playerId) {
        return {
          playerId: parsed.playerId,
          reconnectToken:
            typeof parsed.reconnectToken === "string" ? parsed.reconnectToken : undefined,
        };
      }
      return undefined;
    }
    return { playerId: raw };
  } catch {
    return undefined;
  }
}

function writeStoredRoomSession(
  roomCode: string,
  playerId: string,
  reconnectToken: string,
): void {
  try {
    window.sessionStorage.setItem(
      storageKeyForRoom(roomCode),
      JSON.stringify({ playerId, reconnectToken } satisfies StoredRoomSession),
    );
  } catch {
    // ignore storage failures
  }
}

function playSfxForEvent(event: SfxEventType, payload?: Record<string, unknown>): void {
  switch (event) {
    case "letter_lock": {
      const len = typeof payload?.fragmentLength === "number" ? payload.fragmentLength : 1;
      sfx.letterLock(len);
      break;
    }
    case "word_completed":
      sfx.wordCompletedBuzz();
      break;
    case "challenge_start":
      sfx.challengeSiren();
      break;
    case "challenge_reject":
      sfx.rejectBuzz();
      break;
    case "challenge_win_bluffer":
      sfx.bluffSurvivedFanfare();
      break;
    case "challenge_win_challenger":
      sfx.bluffCaughtBuzz();
      break;
    case "timeout":
      sfx.wordCompletedBuzz();
      break;
    case "ghost_transform":
      sfx.ghostChime();
      break;
    case "round_start":
      sfx.roundStartChime();
      break;
    case "game_over":
      sfx.victoryFanfare();
      break;
    case "player_join":
      sfx.playerJoinBlip();
      break;
  }
}

export function useRoomConnection({
  roomCode,
  playerName,
  asSpectator = false,
  enabled = true,
}: UseRoomConnectionOptions): RoomConnectionApi {
  const [roomEnded, setRoomEnded] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [activeEmotes, setActiveEmotes] = useState<GhostEmote[]>([]);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const clockOffsetRef = useRef<number>(0);
  const playerIdRef = useRef<string | null>(null);
  const reconnectTokenRef = useRef<string | null>(null);
  const playerNameRef = useRef<string>(playerName);
  const asSpectatorRef = useRef<boolean>(asSpectator);
  const errorTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const lastTellSentAtRef = useRef<number>(0);
  const pendingTellTimerRef = useRef<number | null>(null);
  const pendingTellPayloadRef = useRef<{ side: Side; letter: string | null } | null>(null);
  const lastOpponentTellSideRef = useRef<Side | null>(null);
  const lastChallengeTextLenRef = useRef<number>(0);

  playerNameRef.current = playerName;
  asSpectatorRef.current = asSpectator;

  const showError = useCallback((message: string) => {
    setErrorToast(message);
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
    }
    errorTimerRef.current = window.setTimeout(() => {
      setErrorToast(null);
      errorTimerRef.current = null;
    }, 4500);
  }, []);

  const dismissError = useCallback(() => {
    setErrorToast(null);
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore send errors on closing sockets
    }
  }, []);

  const getSyncedNow = useCallback(() => {
    return Date.now() + clockOffsetRef.current;
  }, []);

  useEffect(() => {
    setRoomEnded(null);
    dismissError();
    setSnapshot(null);
    setPlayerId(null);
    setActiveEmotes([]);
    playerIdRef.current = null;
    reconnectTokenRef.current = null;
    if (!roomCode || !enabled) {
      setStatus("idle");
      return;
    }

    let disposed = false;
    const normalizedCode = roomCode.toUpperCase();
    reconnectAttemptRef.current = 0;

    const cleanupTimers = () => {
      if (pingIntervalRef.current !== null) {
        window.clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pendingTellTimerRef.current !== null) {
        window.clearTimeout(pendingTellTimerRef.current);
        pendingTellTimerRef.current = null;
      }
    };

    const endSession = (reason: string) => {
      disposed = true;
      cleanupTimers();
      setStatus("disconnected");
      setSnapshot(null);
      setRoomEnded(reason);
      wsRef.current?.close();
    };

    const connect = (isReconnect: boolean) => {
      if (disposed) return;
      cleanupTimers();
      setStatus(isReconnect ? "reconnecting" : "connecting");

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/ws/room/${encodeURIComponent(normalizedCode)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.addEventListener("open", () => {
        if (disposed) {
          ws.close();
          return;
        }
        const stored = readStoredRoomSession(normalizedCode);
        const existingId = playerIdRef.current ?? stored?.playerId;
        const existingToken = reconnectTokenRef.current ?? stored?.reconnectToken;
        const joinMsg: ClientMessage = {
          type: "join",
          name: playerNameRef.current,
          playerId: existingId,
          reconnectToken: existingToken,
          asSpectator: asSpectatorRef.current,
        };
        ws.send(JSON.stringify(joinMsg));

        // Initial clock sync ping + periodic keepalive
        ws.send(JSON.stringify({ type: "ping", clientTime: Date.now() } satisfies ClientMessage));
        pingIntervalRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping", clientTime: Date.now() } satisfies ClientMessage));
          }
        }, 8000);
      });

      ws.addEventListener("message", (event) => {
        if (disposed) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case "welcome": {
            reconnectAttemptRef.current = 0;
            setStatus("connected");
            playerIdRef.current = msg.playerId;
            reconnectTokenRef.current = msg.reconnectToken;
            setPlayerId(msg.playerId);
            writeStoredRoomSession(normalizedCode, msg.playerId, msg.reconnectToken);
            const approxOffset = msg.snapshot.serverNow - Date.now();
            clockOffsetRef.current = approxOffset;
            setClockOffsetMs(approxOffset);
            setSnapshot(msg.snapshot);
            lastChallengeTextLenRef.current = msg.snapshot.challenge?.typedText.length ?? 0;
            break;
          }
          case "state": {
            setSnapshot(msg.snapshot);
            lastChallengeTextLenRef.current = msg.snapshot.challenge?.typedText.length ?? 0;
            break;
          }
          case "tell": {
            if (msg.tell && msg.tell.playerId !== playerIdRef.current) {
              if (lastOpponentTellSideRef.current !== msg.tell.side) {
                lastOpponentTellSideRef.current = msg.tell.side;
                sfx.hoverTick();
              }
            } else if (!msg.tell) {
              lastOpponentTellSideRef.current = null;
            }
            setSnapshot((prev) => (prev ? { ...prev, cursorTell: msg.tell } : prev));
            break;
          }
          case "challenge_type": {
            if (msg.typedText.length !== lastChallengeTextLenRef.current) {
              lastChallengeTextLenRef.current = msg.typedText.length;
              sfx.keyClack();
            }
            setSnapshot((prev) => {
              if (!prev || !prev.challenge) return prev;
              return {
                ...prev,
                challenge: {
                  ...prev.challenge,
                  typedText: msg.typedText,
                },
              };
            });
            break;
          }
          case "emote": {
            sfx.emotePop();
            const incoming = msg.emote;
            setActiveEmotes((prev) => [...prev.slice(-14), incoming]);
            window.setTimeout(() => {
              setActiveEmotes((prev) => prev.filter((item) => item.id !== incoming.id));
            }, 3200);
            break;
          }
          case "sfx_event": {
            playSfxForEvent(msg.event, msg.payload);
            break;
          }
          case "error": {
            sfx.rejectBuzz();
            if (msg.code === "KICKED") {
              endSession(msg.message);
              return;
            }
            showError(msg.message);
            break;
          }
          case "pong": {
            const now = Date.now();
            const rtt = Math.max(0, now - msg.clientTime);
            const sampleOffset = msg.serverNow - (msg.clientTime + rtt / 2);
            // Smooth offset to prevent timer jitter
            const blended =
              clockOffsetRef.current === 0
                ? sampleOffset
                : Math.round(clockOffsetRef.current * 0.65 + sampleOffset * 0.35);
            clockOffsetRef.current = blended;
            setClockOffsetMs(blended);
            break;
          }
        }
      });

      ws.addEventListener("close", (event) => {
        if (disposed) return;
        if (event.code === 4004) {
          return endSession("Room not found. Check the code or ask for a new invite.");
        }
        if (event.code === 4001) return endSession("The host removed you from the room.");
        if (event.code === 4002) return endSession("You joined this room in another tab.");
        cleanupTimers();
        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current = Math.min(attempt + 1, 6);
        const delayMs = Math.min(6000, Math.round(750 * Math.pow(1.65, attempt)));
        setStatus("reconnecting");
        reconnectTimerRef.current = window.setTimeout(() => {
          connect(true);
        }, delayMs);
      });

      ws.addEventListener("error", () => {
        // Close listener handles reconnect backoff
      });
    };

    connect(false);

    return () => {
      disposed = true;
      cleanupTimers();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setStatus("disconnected");
    };
  }, [roomCode, enabled, showError, dismissError]);

  useEffect(() => {
    return () => {
      if (errorTimerRef.current !== null) {
        window.clearTimeout(errorTimerRef.current);
      }
    };
  }, []);

  const sendCursorTell = useCallback(
    (side: Side, letter: string | null) => {
      const now = Date.now();
      const elapsed = now - lastTellSentAtRef.current;
      const throttleMs = 60;

      if (elapsed >= throttleMs) {
        lastTellSentAtRef.current = now;
        pendingTellPayloadRef.current = null;
        if (pendingTellTimerRef.current !== null) {
          window.clearTimeout(pendingTellTimerRef.current);
          pendingTellTimerRef.current = null;
        }
        send({ type: "cursor_tell", side, letter });
      } else {
        pendingTellPayloadRef.current = { side, letter };
        if (pendingTellTimerRef.current === null) {
          pendingTellTimerRef.current = window.setTimeout(() => {
            pendingTellTimerRef.current = null;
            const pending = pendingTellPayloadRef.current;
            if (pending) {
              pendingTellPayloadRef.current = null;
              lastTellSentAtRef.current = Date.now();
              send({ type: "cursor_tell", side: pending.side, letter: pending.letter });
            }
          }, throttleMs - elapsed);
        }
      }
    },
    [send]
  );

  const submitLetter = useCallback(
    (side: Side, letter: string) => {
      send({ type: "submit_letter", side, letter: letter.toUpperCase() });
    },
    [send]
  );

  const triggerChallenge = useCallback(() => send({ type: "trigger_challenge" }), [send]);
  const sendChallengeTyping = useCallback(
    (text: string) => send({ type: "challenge_typing", text }),
    [send]
  );
  const submitChallengeWord = useCallback(
    (word: string) => send({ type: "challenge_submit", word }),
    [send]
  );
  const foldChallenge = useCallback(() => send({ type: "challenge_fold" }), [send]);
  const sendGhostEmote = useCallback(
    (emoji: string) => send({ type: "ghost_emote", emoji }),
    [send]
  );
  const updateRules = useCallback(
    (rules: Partial<RoomRules>) => send({ type: "update_rules", rules }),
    [send]
  );
  const addBot = useCallback(
    (personality?: BotPersonality) => send({ type: "add_bot", personality }),
    [send]
  );
  const removeBot = useCallback((botId: string) => send({ type: "remove_bot", botId }), [send]);
  const toggleRole = useCallback((role: PlayerRole) => send({ type: "toggle_role", role }), [send]);
  const kickPlayer = useCallback(
    (targetId: string) => send({ type: "kick_player", playerId: targetId }),
    [send]
  );
  const startGame = useCallback(() => send({ type: "start_game" }), [send]);
  const toggleReplayPause = useCallback(() => send({ type: "toggle_replay_pause" }), [send]);
  const nextRoundNow = useCallback(() => send({ type: "next_round_now" }), [send]);
  const playAgain = useCallback(() => send({ type: "play_again" }), [send]);

  return {
    status,
    playerId,
    snapshot,
    activeEmotes,
    errorToast,
    roomEnded,
    clockOffsetMs,
    getSyncedNow,
    dismissError,
    send,
    sendCursorTell,
    submitLetter,
    triggerChallenge,
    sendChallengeTyping,
    submitChallengeWord,
    foldChallenge,
    sendGhostEmote,
    updateRules,
    addBot,
    removeBot,
    toggleRole,
    kickPlayer,
    startGame,
    toggleReplayPause,
    nextRoundNow,
    playAgain,
    returnToLobby: () => send({ type: "return_to_lobby" }),
  };
}
