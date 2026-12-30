import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Eye,
  BookOpen,
  Maximize,
  Minimize,
  Loader2,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { sanitizePlayerName, sanitizeRoomCode } from "@shared/protocol";
import { Popup, Spirit } from "./components/Arcade";
import { ChallengeTheater } from "@src/components/ChallengeTheater";
import { GameArena } from "@src/components/GameArena";
import { GameOverView } from "@src/components/GameOverView";
import { HomeScreen } from "@src/components/HomeScreen";
import { LobbyView } from "@src/components/LobbyView";
import { RoundResultModal } from "@src/components/RoundResultModal";
import { sfx } from "@src/lib/sfx";
import { useRoomConnection } from "@src/lib/useRoomConnection";

const PLAYER_NAME_KEY = "ghosted_player_name";

function readInitialRoomFromUrl(): string | null {
  try {
    const url = new URL(window.location.href);
    const paramRoom = url.searchParams.get("room");
    if (paramRoom) {
      const cleaned = sanitizeRoomCode(paramRoom);
      if (cleaned.length >= 4) return cleaned;
    }
    const match = url.pathname.match(/^\/r\/([A-Za-z0-9]{4,8})\/?$/);
    if (match?.[1]) {
      return sanitizeRoomCode(match[1]);
    }
  } catch {
    // ignore URL parse errors
  }
  return null;
}

function readSavedPlayerName(): string {
  try {
    return window.localStorage.getItem(PLAYER_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function syncUrlWithRoom(roomCode: string | null): void {
  try {
    const target = roomCode ? `/?room=${encodeURIComponent(roomCode)}` : "/";
    if (window.location.pathname + window.location.search !== target) {
      window.history.replaceState(null, "", target);
    }
  } catch {
    // ignore history errors
  }
}

export function App() {
  const initialRoom = readInitialRoomFromUrl();
  const initialSavedName = readSavedPlayerName();

  const [playerName, setPlayerName] = useState<string>(initialSavedName);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(
    initialRoom && initialSavedName.trim().length > 0 ? initialRoom : null,
  );
  const [pendingInviteRoom, setPendingInviteRoom] = useState<string | null>(
    initialRoom && initialSavedName.trim().length === 0 ? initialRoom : null,
  );
  const [joinAsSpectator, setJoinAsSpectator] = useState<boolean>(false);
  const [help, setHelp] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const changed = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  const [muted, setMuted] = useState<boolean>(() => sfx.isMuted());

  const handleChangePlayerName = useCallback((next: string) => {
    const trimmedMax = next.slice(0, 18);
    setPlayerName(trimmedMax);
    try {
      window.localStorage.setItem(PLAYER_NAME_KEY, trimmedMax);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleJoinRoom = useCallback((code: string, asSpectator = false) => {
    const cleaned = sanitizeRoomCode(code);
    if (cleaned.length < 4) return;
    setPendingInviteRoom(null);
    setJoinAsSpectator(asSpectator);
    setActiveRoomCode(cleaned);
    syncUrlWithRoom(cleaned);
  }, []);

  const handleLeaveRoom = useCallback(() => {
    setActiveRoomCode(null);
    setPendingInviteRoom(null);
    setJoinAsSpectator(false);
    syncUrlWithRoom(null);
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = sfx.toggleMute();
    setMuted(nextMuted);
    if (!nextMuted) {
      sfx.hoverTick();
    }
  }, []);

  // Keep browser popstate synced if user navigates back/forward
  useEffect(() => {
    const onPopState = () => {
      const code = readInitialRoomFromUrl();
      if (!code) {
        setActiveRoomCode(null);
        setPendingInviteRoom(null);
      } else if (readSavedPlayerName().trim().length > 0) {
        setActiveRoomCode(code);
        setPendingInviteRoom(null);
      } else {
        setActiveRoomCode(null);
        setPendingInviteRoom(code);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const effectiveName = sanitizePlayerName(playerName);
  const room = useRoomConnection({
    roomCode: activeRoomCode,
    playerName: effectiveName,
    asSpectator: joinAsSpectator,
    enabled: Boolean(activeRoomCode),
  });

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [room.snapshot?.phase, activeRoomCode]);

  const handleConfirmInviteJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingInviteRoom) return;
    sfx.unlock();
    const safe = sanitizePlayerName(playerName);
    handleChangePlayerName(safe);
    sfx.playerJoinBlip();
    handleJoinRoom(pendingInviteRoom, joinAsSpectator);
  };

  return (
    <div className={activeRoomCode || pendingInviteRoom ? "world in-room" : "world"}>
      <header className="topline">
        {activeRoomCode || pendingInviteRoom ? (
          <button className="wordmark" onClick={handleLeaveRoom} title="Leave room">
            <Spirit />
            Ghosted
          </button>
        ) : (
          <button className="tool" onClick={() => setHelp(true)}>
            <BookOpen />
            How to play
          </button>
        )}
        <div className="tools">
          {activeRoomCode && (
            <div className="connection">
              <i className={room.status} />
              {room.status === "connected" ? activeRoomCode : room.status}
            </div>
          )}
          <button
            className="tool"
            onClick={handleToggleMute}
            aria-label={muted ? "Unmute sound" : "Mute sound"}
            title={muted ? "Unmute sound" : "Mute sound"}
          >
            {muted ? <VolumeX /> : <Volume2 />}
          </button>
          {document.fullscreenEnabled && (
            <button
              className="tool"
              title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
              aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
              onClick={() =>
                void (
                  fullscreen ? document.exitFullscreen() : document.documentElement.requestFullscreen()
                ).catch(() => {})
              }
            >
              {fullscreen ? <Minimize /> : <Maximize />}
            </button>
          )}
        </div>
      </header>
      {help && (
        <Popup title="How to play" close={() => setHelp(false)}>
          <div className="example" aria-hidden="true">
            <span>+</span>
            <b>R</b>
            <b>A</b>
            <b>N</b>
            <span>+</span>
          </div>
          <ol className="rules">
            <li>
              <b>Add one letter.</b> Choose either end, then tap or type a letter before time runs out.
              Put T before RAN to start spelling TRANSIT.
            </li>
            <li>
              <b>Don’t complete a word.</b> Finish a word of four or more letters, like RANT, or run out
              of time and you take a strike.
            </li>
            <li>
              <b>Call a bluff.</b> Challenge the last player to type a word containing the exact string
              of letters. If they can, you take the strike. If they can’t, they do.
            </li>
            <li>
              <b>Stay alive.</b> Collect G, H and O and you become a ghost. The last player standing
              wins.
            </li>
          </ol>
          <button className="push primary" onClick={() => setHelp(false)}>
            Got it
          </button>
        </Popup>
      )}

      {/* Global Error Toast */}
      {room.errorToast && (
        <div
          role="alert"
          className="fixed bottom-4 left-4 sm:left-auto right-4 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-[#ff2e63]/65 bg-[#190a12]/95 px-4 py-3 text-sm font-medium text-[#ff8aa6] shadow-[0_14px_34px_-8px_rgba(0,0,0,0.9)] backdrop-blur-md"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff2e63]" />
          <span className="flex-1">{room.errorToast}</span>
          <button
            type="button"
            onClick={room.dismissError}
            aria-label="Dismiss alert"
            className="rounded p-0.5 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Content Stage */}
      <main className="flex flex-1 flex-col">
        {pendingInviteRoom && !activeRoomCode ? (
          <form onSubmit={handleConfirmInviteJoin} className="window m-auto p-6">
            <h2 className="mb-5">
              Join room <span className="mint">{pendingInviteRoom}</span>
            </h2>
            <label htmlFor="invite-nickname" className="pixel">
              Nickname
            </label>
            <div className="entry">
              <Spirit />
              <input
                id="invite-nickname"
                autoFocus
                maxLength={18}
                value={playerName}
                onChange={(e) => handleChangePlayerName(e.target.value)}
                placeholder="Enter your name"
              />
            </div>
            <div className="options">
              <button
                type="button"
                aria-pressed={!joinAsSpectator}
                onClick={() => setJoinAsSpectator(false)}
              >
                <Users />
                Play
              </button>
              <button
                type="button"
                aria-pressed={joinAsSpectator}
                onClick={() => setJoinAsSpectator(true)}
              >
                <Eye />
                Watch
              </button>
            </div>
            <button type="submit" className="push primary">
              {joinAsSpectator ? "Watch Room" : "Join Room"}
            </button>
            <button type="button" className="link mx-auto mt-4" onClick={handleLeaveRoom}>
              Back to home
            </button>
          </form>
        ) : !activeRoomCode ? (
          <HomeScreen
            playerName={playerName}
            onChangePlayerName={handleChangePlayerName}
            onJoinRoom={handleJoinRoom}
          />
        ) : !room.snapshot ? (
          <div className="window m-auto text-center p-7">
            <Loader2 className="mx-auto mb-4 animate-spin mint" size={34} />
            <h2>
              Joining <span className="mint">{activeRoomCode}</span>…
            </h2>
            <button type="button" onClick={handleLeaveRoom} className="link mx-auto mt-4">
              Back to home
            </button>
          </div>
        ) : room.snapshot.phase === "lobby" ? (
          <LobbyView
            snapshot={room.snapshot}
            myId={room.playerId}
            onLeave={handleLeaveRoom}
            onUpdateRules={room.updateRules}
            onAddBot={room.addBot}
            onRemoveBot={room.removeBot}
            onToggleRole={room.toggleRole}
            onKickPlayer={room.kickPlayer}
            onStartGame={room.startGame}
          />
        ) : room.snapshot.phase === "playing" ? (
          <GameArena
            snapshot={room.snapshot}
            myId={room.playerId}
            activeEmotes={room.activeEmotes}
            getSyncedNow={room.getSyncedNow}
            onSendCursorTell={room.sendCursorTell}
            onSubmitLetter={room.submitLetter}
            onTriggerChallenge={room.triggerChallenge}
            onSendGhostEmote={room.sendGhostEmote}
            onLeave={handleLeaveRoom}
          />
        ) : room.snapshot.phase === "challenge" ? (
          <ChallengeTheater
            snapshot={room.snapshot}
            myId={room.playerId}
            activeEmotes={room.activeEmotes}
            getSyncedNow={room.getSyncedNow}
            onTyping={room.sendChallengeTyping}
            onSubmitWord={room.submitChallengeWord}
            onFold={room.foldChallenge}
            onSendGhostEmote={room.sendGhostEmote}
          />
        ) : room.snapshot.phase === "round_result" ? (
          <RoundResultModal
            snapshot={room.snapshot}
            myId={room.playerId}
            getSyncedNow={room.getSyncedNow}
            onTogglePause={room.toggleReplayPause}
            onNextRound={room.nextRoundNow}
          />
        ) : (
          <GameOverView
            snapshot={room.snapshot}
            myId={room.playerId}
            onPlayAgain={room.playAgain}
            onLeave={handleLeaveRoom}
          />
        )}
      </main>
    </div>
  );
}

export default App;
