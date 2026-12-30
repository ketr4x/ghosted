import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, LogOut, Swords } from "lucide-react";
import { Emotes, Spirit, Strikes } from "./Arcade";
import type { GhostEmote, RoomSnapshot, Side } from "@shared/protocol";
import { SpectralHud } from "@src/components/SpectralHud";
import { sfx } from "@src/lib/sfx";

interface GameArenaProps {
  snapshot: RoomSnapshot;
  myId: string | null;
  activeEmotes: GhostEmote[];
  getSyncedNow: () => number;
  onSendCursorTell: (side: Side, letter: string | null) => void;
  onSubmitLetter: (side: Side, letter: string) => void;
  onTriggerChallenge: () => void;
  onSendGhostEmote: (emoji: string) => void;
  onLeave: () => void;
}

const KEYBOARD_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M"],
] as const;

export function GameArena({
  snapshot,
  myId,
  activeEmotes,
  getSyncedNow,
  onSendCursorTell,
  onSubmitLetter,
  onTriggerChallenge,
  onSendGhostEmote,
  onLeave,
}: GameArenaProps) {
  const [selectedSide, setSelectedSide] = useState<Side>("right");
  const [hoveredLetter, setHoveredLetter] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number>(snapshot.rules.turnSeconds * 1000);
  const [lockedThisTurn, setLockedThisTurn] = useState(false);

  const lastHeartbeatSecRef = useRef<number | null>(null);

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
    myId && snapshot.phase === "playing" && snapshot.activePlayerId === myId && me?.status === "alive",
  );

  const canChallenge = Boolean(
    isMyTurn && snapshot.fragment.length >= 1 && snapshot.lastMoverId && snapshot.lastMoverId !== myId,
  );

  const activeRoster = useMemo(
    () =>
      snapshot.players
        .filter((p) => p.role === "player")
        .sort((a, b) => snapshot.turnOrder.indexOf(a.id) - snapshot.turnOrder.indexOf(b.id)),
    [snapshot.players, snapshot.turnOrder],
  );

  // Reset per-turn selection lock whenever turn/fragment changes
  useEffect(() => {
    setLockedThisTurn(false);
    setHoveredLetter(null);
    lastHeartbeatSecRef.current = null;
    if (snapshot.fragment.length === 0) {
      setSelectedSide("right");
    }
  }, [snapshot.activePlayerId, snapshot.fragment, snapshot.roundNumber]);

  // Safety unlock if a submission is rejected or dropped over the network
  useEffect(() => {
    if (!lockedThisTurn) return;
    const id = window.setTimeout(() => setLockedThisTurn(false), 1200);
    return () => window.clearTimeout(id);
  }, [lockedThisTurn]);

  // Synchronized countdown ticker + final-3s heartbeat SFX
  useEffect(() => {
    const deadline = snapshot.turnDeadlineAt;
    if (!deadline || snapshot.phase !== "playing") {
      setRemainingMs(snapshot.rules.turnSeconds * 1000);
      return;
    }

    let rafId = 0;
    const tick = () => {
      const rem = Math.max(0, deadline - getSyncedNow());
      setRemainingMs(rem);

      const ceilSec = Math.ceil(rem / 1000);
      if (ceilSec <= 3 && ceilSec >= 1 && lastHeartbeatSecRef.current !== ceilSec) {
        lastHeartbeatSecRef.current = ceilSec;
        const urgency = ceilSec === 1 ? 1 : ceilSec === 2 ? 0.65 : 0.35;
        sfx.heartbeat(urgency);
      }

      if (rem > 0) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [snapshot.turnDeadlineAt, snapshot.phase, snapshot.rules.turnSeconds, getSyncedNow]);

  // Broadcast initial side tell when turn begins
  useEffect(() => {
    if (isMyTurn && snapshot.fragment.length > 0) {
      onSendCursorTell(selectedSide, null);
    }
  }, [isMyTurn, selectedSide, snapshot.fragment.length, onSendCursorTell]);

  const handleSelectSide = (side: Side) => {
    if (!isMyTurn || snapshot.fragment.length === 0) return;
    if (selectedSide !== side) {
      sfx.hoverTick();
      setSelectedSide(side);
      onSendCursorTell(side, hoveredLetter);
    }
  };

  const handleLockLetter = (letter: string) => {
    if (!isMyTurn || lockedThisTurn) return;
    const upper = letter.toUpperCase();
    if (!/^[A-Z]$/.test(upper)) return;
    setLockedThisTurn(true);
    sfx.unlock();
    onSubmitLetter(snapshot.fragment.length === 0 ? "right" : selectedSide, upper);
  };

  const handleChallengeClick = () => {
    if (!canChallenge || lockedThisTurn) return;
    setLockedThisTurn(true);
    sfx.unlock();
    onTriggerChallenge();
  };

  // Physical keyboard controls when it is my turn
  useEffect(() => {
    if (!isMyTurn) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Tab" && !e.shiftKey && target === document.body && snapshot.fragment.length) {
        // Keep Tab available for navigation once a slot has focus.
        e.preventDefault();
        const nextSide = selectedSide === "left" ? "right" : "left";
        setSelectedSide(nextSide);
        document.querySelector<HTMLButtonElement>(`[data-side="${nextSide}"]`)?.focus();
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (snapshot.fragment.length > 0) {
          setSelectedSide("left");
          sfx.hoverTick();
          onSendCursorTell("left", null);
        }
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (snapshot.fragment.length > 0) {
          setSelectedSide("right");
          sfx.hoverTick();
          onSendCursorTell("right", null);
        }
        return;
      }

      if (
        (e.key === " " &&
          (!target?.matches("button:focus-visible") || target.classList.contains("slot"))) ||
        e.key === "!"
      ) {
        if (canChallenge && !lockedThisTurn) {
          e.preventDefault();
          setLockedThisTurn(true);
          onTriggerChallenge();
        }
        return;
      }

      if (/^[a-zA-Z]$/.test(e.key) && !lockedThisTurn) {
        e.preventDefault();
        setLockedThisTurn(true);
        onSubmitLetter(snapshot.fragment.length === 0 ? "right" : selectedSide, e.key.toUpperCase());
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isMyTurn,
    canChallenge,
    lockedThisTurn,
    selectedSide,
    snapshot.fragment.length,
    onSendCursorTell,
    onSubmitLetter,
    onTriggerChallenge,
  ]);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(snapshot.roomCode);
      sfx.hoverTick();
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const totalTurnMs = snapshot.rules.turnSeconds * 1000;
  const timerRatio = Math.max(0, Math.min(1, remainingMs / Math.max(1, totalTurnMs)));
  const remainingSecText = (remainingMs / 1000).toFixed(1);
  const isUrgent = remainingMs <= 2600;
  const isWarning = !isUrgent && remainingMs <= 3800;

  // Opponent cursor tell state
  const opponentTell =
    !isMyTurn && snapshot.cursorTell && snapshot.cursorTell.playerId === snapshot.activePlayerId
      ? snapshot.cursorTell
      : null;

  const fragmentChars = snapshot.fragment.toUpperCase().split("");
  const newestIndex =
    fragmentChars.length === 0 ? -1 : lastMove?.side === "left" ? 0 : fragmentChars.length - 1;

  const preview = isMyTurn ? hoveredLetter : opponentTell?.letter?.toUpperCase();
  const side = isMyTurn ? selectedSide : opponentTell?.side;
  const locked = !isMyTurn || lockedThisTurn;
  const slot = (end: Side) => {
    const active = side === end || !fragmentChars.length;
    return (
      <button
        data-side={end}
        title={end === "left" ? "Add to front (←)" : "Add to back (→)"}
        className={`slot ${active ? (isMyTurn ? "selected" : "tell") : ""}`}
        aria-label={end === "left" ? "Insert letter at front" : "Insert letter at back"}
        aria-pressed={active}
        disabled={locked || !fragmentChars.length}
        onClick={() => handleSelectSide(end)}
      >
        {active && preview ? preview : "+"}
      </button>
    );
  };

  return (
    <section className="stage arena">
      <Emotes items={activeEmotes} />
      <div className="spread stage-title">
        <h1>Round {snapshot.roundNumber}</h1>
        <div className="flex items-center gap-5">
          <button className="link" onClick={copyCode}>
            {copiedCode ? (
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
            title={player.name}
            className={`seat ${player.id === snapshot.activePlayerId ? "current" : player.status}`}
          >
            <Spirit color={player.accentColor} cheeky={player.botPersonality === "bluffer"} />
            <div className="min-w-0">
              <strong className="block truncate">{player.id === myId ? "You" : player.name}</strong>
              <Strikes word={snapshot.rules.strikeWord} count={player.strikes} />
            </div>
          </div>
        ))}
      </div>

      <div className="window board">
        <div className="spread turn">
          <h2 className={isMyTurn ? "mint" : ""} aria-live="polite">
            {isMyTurn ? "Your turn" : `${activePlayer?.name ?? "Opponent"}’s turn`}
          </h2>
          <strong className={isUrgent ? "pink" : isWarning ? "gold" : "mint"}>
            {remainingSecText}s
          </strong>
        </div>
        <div className="track">
          <div
            className={isUrgent ? "pink" : isWarning ? "gold" : "mint"}
            style={{ width: timerRatio * 100 + "%" }}
          />
        </div>
        <div
          className="tiles"
          style={{
            fontSize: `min(52px, ${36 / (fragmentChars.length + 2)}rem, ${48 / (fragmentChars.length + 2)}vw)`,
          }}
        >
          {fragmentChars.length > 0 && slot("left")}
          {fragmentChars.map((ch, i) => (
            <b key={`${i}-${ch}`} className={i === newestIndex ? "latest animate-tile-pop" : ""}>
              {ch}
            </b>
          ))}
          {slot("right")}
        </div>
        <div className="instructions">
          {isMyTurn ? (
            fragmentChars.length ? (
              <>
                Pick an end<small className="hidden sm:inline"> (← / →)</small>, then type a letter.{" "}
                <span>Avoid {snapshot.rules.minWordLength}+ letter words.</span>
              </>
            ) : (
              <>
                Play any letter to begin.{" "}
                <span>Avoid {snapshot.rules.minWordLength}+ letter words.</span>
              </>
            )
          ) : opponentTell ? (
            <span className="gold">
              {activePlayer?.name} is considering {preview ?? "a letter"}
              {fragmentChars.length > 0 && (side === "left" ? " at the front" : " at the back")}…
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

        {!snapshot.spectralIntel && (
          <>
            <div
              className="keyboard"
              onMouseLeave={() => {
                if (isMyTurn) {
                  setHoveredLetter(null);
                  onSendCursorTell(selectedSide, null);
                }
              }}
            >
              {KEYBOARD_ROWS.map((row, i) => (
                <div key={i}>
                  {row.map((letter) => (
                    <button
                      key={letter}
                      disabled={locked}
                      className={preview === letter ? (isMyTurn ? "selected" : "tell") : ""}
                      onMouseEnter={() => {
                        if (!locked) {
                          setHoveredLetter(letter);
                          onSendCursorTell(selectedSide, letter);
                          sfx.hoverTick();
                        }
                      }}
                      onClick={() => handleLockLetter(letter)}
                    >
                      {letter}
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <button
              className="push duel"
              disabled={!canChallenge || locked}
              onClick={handleChallengeClick}
            >
              <Swords />
              Challenge <kbd>Space</kbd>
            </button>
          </>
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
