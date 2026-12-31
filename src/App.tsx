import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Eye,
  BookOpen,
  Maximize,
  Minimize,
  Loader2,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { sanitizePlayerName, sanitizeRoomCode } from "@shared/protocol";
import { HowToPlay } from "./components/HowToPlay";
import { Emotes, Popup, Spirit } from "./components/Arcade";
import { ChallengeTheater } from "@src/components/ChallengeTheater";
import { DailyPuzzleView } from "./components/DailyPuzzleView";
import { GameArena } from "@src/components/GameArena";
import { GameOverView } from "@src/components/GameOverView";
import { HomeScreen } from "@src/components/HomeScreen";
import { LobbyView } from "@src/components/LobbyView";
import {
  AuthSetupModal,
  GoogleMark,
  ProfileModal,
  UserAvatar,
} from "@src/components/ProfileModal";
import { RoundResultModal } from "@src/components/RoundResultModal";
import { sfx } from "@src/lib/sfx";
import { useAuth } from "@src/lib/useAuth";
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
  const [daily, setDaily] = useState(
    () => !initialRoom && new URLSearchParams(location.search).has("daily"),
  );
  const [joinAsSpectator, setJoinAsSpectator] = useState<boolean>(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [help, setHelp] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [authSetupOpen, setAuthSetupOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const auth = useAuth();
  const isLocalhost =
    window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const showSignInButton = !auth.loading && !auth.user && (auth.configured || isLocalhost);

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

  // Seed empty nickname from the signed-in Google profile without overwriting a custom name.
  useEffect(() => {
    if (auth.user?.nickname && playerName.trim().length === 0) {
      handleChangePlayerName(auth.user.nickname);
    }
  }, [auth.user?.nickname, playerName, handleChangePlayerName]);

  const handleSignInClick = useCallback(() => {
    sfx.unlock();
    sfx.hoverTick();
    if (auth.configured) {
      auth.signIn();
    } else {
      setAuthSetupOpen(true);
    }
  }, [auth]);

  const handleOpenDaily = useCallback(() => {
    sfx.unlock();
    sfx.hoverTick();
    setConfirmLeave(false);
    setHelp(false);
    setActiveRoomCode(null);
    setPendingInviteRoom(null);
    setJoinAsSpectator(false);
    window.history.pushState(null, "", "/?daily");
    setDaily(true);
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
    setConfirmLeave(false);
    setHelp(false);
    setDaily(false);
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
      setHelp(false);
      setConfirmLeave(false);
      setJoinAsSpectator(false);
      setDaily(!code && new URLSearchParams(location.search).has("daily"));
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
  }, [room.snapshot?.phase, activeRoomCode, daily]);

  const phase = room.snapshot?.phase;
  const live = phase === "playing" || phase === "challenge" || phase === "round_result";
  const requestLeave = () => {
    if (live) setConfirmLeave(true);
    else handleLeaveRoom();
  };
  useEffect(() => {
    if (phase !== "lobby") setHelp(false);
    if (!live) setConfirmLeave(false);
  }, [phase, live]);

  // Refresh profile stats shortly after a match ends so GameOver -> Stats reflects it immediately.
  useEffect(() => {
    if (phase !== "game_over" || !auth.user) return;
    const id = window.setTimeout(() => {
      void auth.refreshProfile();
    }, 350);
    return () => window.clearTimeout(id);
  }, [phase, auth.user, auth.refreshProfile]);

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
    <div className={activeRoomCode || pendingInviteRoom || daily ? "world in-room" : "world"}>
      <header className="topline">
        {activeRoomCode || pendingInviteRoom || daily ? (
          <button
            className="wordmark"
            onClick={requestLeave}
            aria-label={daily ? "Ghosted home" : "Ghosted · Leave room"}
            title={daily ? "Back to home" : "Leave room"}
          >
            <Spirit />
            <span>Ghosted</span>
          </button>
        ) : (
          <button className="tool" onClick={() => setHelp(true)}>
            <BookOpen />
            How to play
          </button>
        )}
        {(phase === "playing" || phase === "challenge") && <Emotes items={room.activeEmotes} />}
        <div className="tools">
          {activeRoomCode && !room.roomEnded && (
            <div className="connection">
              <i className={room.status} />
              {room.status === "connected" ? activeRoomCode : room.status}
            </div>
          )}
          {auth.user && auth.profile ? (
            <button
              className="tool account-pill"
              onClick={() => {
                sfx.unlock();
                sfx.hoverTick();
                setProfileOpen(true);
              }}
              aria-label="Open profile and stats"
              title="Your profile & stats"
            >
              <UserAvatar picture={auth.user.picture} name={auth.user.name} size={24} />
              <span className="account-label truncate">{auth.user.nickname}</span>
              <Trophy size={15} className="gold account-trophy" aria-hidden="true" />
            </button>
          ) : (
            showSignInButton &&
            !live && (
              <button
                className="tool account-pill signin-pill"
                onClick={handleSignInClick}
                aria-label="Sign in with Google"
                title="Optional: sign in with Google to save stats"
              >
                <GoogleMark />
                <span className="account-label">Sign in</span>
              </button>
            )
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
                  fullscreen
                    ? document.exitFullscreen()
                    : document.documentElement.requestFullscreen()
                ).catch(() => {})
              }
            >
              {fullscreen ? <Minimize /> : <Maximize />}
            </button>
          )}
        </div>
      </header>
      {help && <HowToPlay rules={room.snapshot?.rules} close={() => setHelp(false)} />}
      {profileOpen && auth.profile && (
        <ProfileModal
          profile={auth.profile}
          onClose={() => setProfileOpen(false)}
          onRefresh={auth.refreshProfile}
          onUpdateNickname={auth.updateNickname}
          onChangeLocalNickname={handleChangePlayerName}
          onSignOut={auth.signOut}
          onDeleteAccount={auth.deleteAccount}
          onOpenDaily={!live ? handleOpenDaily : undefined}
        />
      )}
      {authSetupOpen && <AuthSetupModal onClose={() => setAuthSetupOpen(false)} />}
      {confirmLeave && live && (
        <Popup title="Leave this match?" close={() => setConfirmLeave(false)}>
          <p>The game keeps going while you’re away. The timer is still running.</p>
          <div className="pair">
            <button className="push primary" onClick={() => setConfirmLeave(false)}>Stay</button>
            <button className="push" onClick={handleLeaveRoom}>Leave room</button>
          </div>
        </Popup>
      )}

      {/* Global Error Toast */}
      {(room.errorToast || auth.authError) && (
        <div
          role="alert"
          className="fixed bottom-4 left-4 sm:left-auto right-4 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-[#ff2e63]/65 bg-[#190a12]/95 px-4 py-3 text-sm font-medium text-[#ff8aa6] shadow-[0_14px_34px_-8px_rgba(0,0,0,0.9)] backdrop-blur-md"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff2e63]" />
          <span className="flex-1">{room.errorToast ?? auth.authError}</span>
          <button
            type="button"
            onClick={() => {
              if (room.errorToast) room.dismissError();
              else auth.dismissAuthError();
            }}
            aria-label="Dismiss alert"
            className="rounded p-0.5 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Content Stage */}
      <main className="flex flex-1 flex-col">
        {daily ? (
          <DailyPuzzleView
            onLeave={handleLeaveRoom}
            profile={auth.profile}
            authConfigured={auth.configured}
            onRecordDaily={auth.user ? auth.recordDailyResult : undefined}
            onOpenStats={auth.profile ? () => setProfileOpen(true) : undefined}
            onSignIn={auth.configured ? handleSignInClick : undefined}
          />
        ) : pendingInviteRoom && !activeRoomCode ? (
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
            onDaily={handleOpenDaily}
          />
        ) : room.roomEnded ? (
          <div className="window m-auto text-center p-7" role="alert">
            <div className="w-16 mx-auto"><Spirit color="#ff9ace" cheeky /></div>
            <h2 className="my-3">Room {activeRoomCode}</h2>
            <p className="muted mb-5">{room.roomEnded}</p>
            <button className="push primary" onClick={handleLeaveRoom}>Back to home</button>
          </div>
        ) : !room.snapshot || room.status === "reconnecting" ? (
          <div className="window m-auto text-center p-7">
            <Loader2 className="mx-auto mb-4 animate-spin mint" size={34} />
            <h2>
              {room.status === "reconnecting" ? "Rejoining" : "Joining"} <span className="mint">{activeRoomCode}</span>…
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
            onHelp={() => setHelp(true)}
          />
        ) : room.snapshot.phase === "playing" ? (
          <GameArena
            snapshot={room.snapshot}
            myId={room.playerId}
            getSyncedNow={room.getSyncedNow}
            onSendCursorTell={room.sendCursorTell}
            onSubmitLetter={room.submitLetter}
            onTriggerChallenge={room.triggerChallenge}
            onSendGhostEmote={room.sendGhostEmote}
            onLeave={requestLeave}
          />
        ) : room.snapshot.phase === "challenge" ? (
          <ChallengeTheater
            snapshot={room.snapshot}
            myId={room.playerId}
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
            onReturnToLobby={room.returnToLobby}
            onLeave={handleLeaveRoom}
            onOpenStats={auth.profile ? () => setProfileOpen(true) : undefined}
            onSignIn={!auth.user && auth.configured ? handleSignInClick : undefined}
          />
        )}
      </main>
    </div>
  );
}

export default App;
