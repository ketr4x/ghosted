import { useEffect, useMemo, useState } from "react";
import { Check, Copy, LogOut, Swords } from "lucide-react";
import { Spirit, Strikes } from "./Arcade";
import type { RoomSnapshot, Side } from "@shared/protocol";
import { SpectralHud } from "@src/components/SpectralHud";
import { LetterControls } from "./LetterControls";
import { TurnTimer } from "./TurnTimer";
import { sfx } from "@src/lib/sfx";

interface GameArenaProps {
  snapshot: RoomSnapshot;
  myId: string | null;
  getSyncedNow: () => number;
  onSendCursorTell: (side: Side, letter: string | null) => void;
  onSubmitLetter: (side: Side, letter: string) => void;
  onTriggerChallenge: () => void;
  onSendGhostEmote: (emoji: string) => void;
  onLeave: () => void;
}

export function GameArena({
  snapshot,
  myId,
  getSyncedNow,
  onSendCursorTell,
  onSubmitLetter,
  onTriggerChallenge,
  onSendGhostEmote,
  onLeave,
}: GameArenaProps) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "manual">("idle");
  const [lockedThisTurn, setLockedThisTurn] = useState(false);

  const me = useMemo(
    () => snapshot.players.find((p) => p.id === myId) ?? null,
    [snapshot.players, myId],
  );
  const activePlayer = useMemo(
    () => snapshot.players.find((p) => p.id === snapshot.activePlayerId) ?? null,
    [snapshot.players, snapshot.activePlayerId],
  );
  const lastMove = snapshot.currentMoves[snapshot.currentMoves.length - 1] ?? null;

  const isMyTurn = Boolean(
    myId &&
    snapshot.phase === "playing" &&
    snapshot.activePlayerId === myId &&
    me?.status === "alive",
  );

  const canChallenge = Boolean(
    isMyTurn &&
    snapshot.fragment.length >= 1 &&
    snapshot.lastMoverId &&
    snapshot.lastMoverId !== myId,
  );

  const activeRoster = useMemo(
    () =>
      snapshot.players
        .filter((p) => p.role === "player")
        .sort((a, b) => snapshot.turnOrder.indexOf(a.id) - snapshot.turnOrder.indexOf(b.id)),
    [snapshot.players, snapshot.turnOrder],
  );

  const alive = activeRoster.filter((p) => p.status === "alive");
  const next = alive[(alive.findIndex((p) => p.id === snapshot.activePlayerId) + 1) % alive.length];

  // Reset per-turn selection lock whenever turn/fragment changes
  useEffect(() => {
    setLockedThisTurn(false);
  }, [snapshot.activePlayerId, snapshot.fragment, snapshot.roundNumber]);

  // Safety unlock if a submission is rejected or dropped over the network
  useEffect(() => {
    if (!lockedThisTurn) return;
    const id = window.setTimeout(() => setLockedThisTurn(false), 1200);
    return () => window.clearTimeout(id);
  }, [lockedThisTurn]);

  const handleChallengeClick = () => {
    if (!canChallenge || lockedThisTurn) return;
    setLockedThisTurn(true);
    sfx.unlock();
    onTriggerChallenge();
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(snapshot.roomCode);
      sfx.hoverTick();
      setCopyStatus("copied");
    } catch {
      setCopyStatus("manual");
    }
    window.setTimeout(() => setCopyStatus("idle"), 2200);
  };

  // Opponent cursor tell state
  const opponentTell =
    !isMyTurn && snapshot.cursorTell && snapshot.cursorTell.playerId === snapshot.activePlayerId
      ? snapshot.cursorTell
      : null;

  const preview = opponentTell?.letter?.toUpperCase();
  const side = opponentTell?.side;
  const locked = !isMyTurn || lockedThisTurn;

  return (
    <section className="stage arena">
      <div className="spread stage-title">
        <h1>Round {snapshot.roundNumber}</h1>
        <div className="flex items-center gap-5">
          <button className="link" onClick={copyCode}>
            {copyStatus === "manual" ? (
              snapshot.roomCode
            ) : copyStatus === "copied" ? (
              <>
                <Check />
                Copied
              </>
            ) : (
              <>
                <Copy />
                Copy code
              </>
            )}
          </button>
          <button className="link leave" onClick={onLeave}>
            <LogOut />
            Leave
          </button>
        </div>
      </div>
      <div className={`lineup ${activeRoster.length > 4 ? "crowded" : ""}`}>
        {activeRoster.map((player) => (
          <div
            key={player.id}
            title={player.connected ? player.name : player.name + " · Reconnecting"}
            aria-current={player.id === snapshot.activePlayerId ? "true" : undefined}
            className={`seat ${player.id === snapshot.activePlayerId ? "current" : player.status}`}
          >
            <Spirit color={player.accentColor} cheeky={player.botPersonality === "bluffer"} />
            <div className="min-w-0">
              <strong className="block truncate">
                {!player.connected && <i className="offline-dot" aria-label="Disconnected" />}
                {player.id === myId ? "You" : player.name}
              </strong>
              <Strikes word={snapshot.rules.strikeWord} count={player.strikes} />
            </div>
          </div>
        ))}
      </div>

      <div className={`window board ${isMyTurn ? "your-turn" : ""}`}>
        <TurnTimer
          title={isMyTurn ? "Your turn" : `${activePlayer?.name ?? "Opponent"}’s turn`}
          tone={isMyTurn ? "mint" : ""}
          deadline={snapshot.turnDeadlineAt}
          duration={snapshot.rules.turnSeconds * 1000}
          getSyncedNow={getSyncedNow}
        >
          {next && (
            <div className={next.id === myId ? "up-next gold" : "up-next muted"}>
              Next <Spirit color={next.accentColor} />
              <b className="truncate">{next.id === myId ? "You" : next.name}</b>
            </div>
          )}
        </TurnTimer>
        <LetterControls
          fragment={snapshot.fragment}
          latest={lastMove?.side}
          enabled={!locked}
          showKeyboard={!snapshot.spectralIntel}
          tell={opponentTell}
          onTell={onSendCursorTell}
          onPlay={(end, letter) => {
            setLockedThisTurn(true);
            onSubmitLetter(end, letter);
          }}
          onChallenge={canChallenge ? handleChallengeClick : undefined}
        >
          <div className="instructions" role="status">
            {isMyTurn ? (
              snapshot.fragment.length ? (
                <>
                  Pick a + and play a letter. <span>Avoid {snapshot.rules.minWordLength}+ letter words.</span>
                </>
              ) : (
                <>
                  Play any letter to begin.{" "}
                  <span>Avoid {snapshot.rules.minWordLength}+ letter words.</span>
                </>
              )
            ) : !activePlayer?.connected ? (
              <span className="gold">{activePlayer?.name} is reconnecting…</span>
            ) : opponentTell ? (
              <span className="gold">
                {activePlayer?.name} is considering {preview ?? "a letter"}
                {snapshot.fragment.length > 0 &&
                  (side === "left" ? " at the front" : " at the back")}
                …
              </span>
            ) : lastMove ? (
              <>
                {lastMove.playerName} added <b>{lastMove.letter.toUpperCase()}</b> to the{" "}
                {lastMove.side === "left" ? "front" : "back"}.
              </>
            ) : (
              "Waiting for the first letter…"
            )}
          </div>
        </LetterControls>
        {!snapshot.spectralIntel && (
          <button
            className="push duel"
            disabled={!canChallenge || locked}
            aria-keyshortcuts="Space"
            title="Make the last player prove a word containing these letters"
            onClick={handleChallengeClick}
          >
            <Swords />
            <span className="truncate">
              Challenge{canChallenge && lastMove ? " " + lastMove.playerName : ""}
            </span>{" "}
            <kbd>Space</kbd>
          </button>
        )}
        {snapshot.spectralIntel && (
          <SpectralHud
            intel={snapshot.spectralIntel}
            isGhost={me?.status === "ghost"}
            onSendEmote={onSendGhostEmote}
          />
        )}
      </div>
    </section>
  );
}
