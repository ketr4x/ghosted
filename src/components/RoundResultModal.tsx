import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { Explorer, RoundSummary, Spirit, Strikes } from "./Arcade";
import type { RoundResult, RoomSnapshot } from "@shared/protocol";
import { sfx } from "@src/lib/sfx";

interface RoundResultModalProps {
  snapshot: RoomSnapshot;
  myId: string | null;
  getSyncedNow: () => number;
  onTogglePause: () => void;
  onNextRound: () => void;
}

export function RoundResultModal({
  snapshot,
  myId,
  getSyncedNow,
  onTogglePause,
  onNextRound,
}: RoundResultModalProps) {
  const result = snapshot.roundResult;
  const me = snapshot.players.find((p) => p.id === myId) ?? null;
  const isHost = Boolean(me?.isHost);

  const replay = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const row = replay.current;
    if (!row) return;
    function updateEdges() {
      if (!row) return;
      setEdges({
        left: row.scrollLeft > 1,
        right: row.scrollLeft + row.clientWidth < row.scrollWidth - 1,
      });
    }
    const observer = new ResizeObserver(updateEdges);
    observer.observe(row);
    row.addEventListener("scroll", updateEdges);
    // Start with the decisive move in view, even on a narrow phone.
    row.scrollLeft = row.scrollWidth;
    updateEdges();
    return () => {
      observer.disconnect();
      row.removeEventListener("scroll", updateEdges);
    };
  }, [result?.roundNumber]);

  if (!result) return null;

  const verdict = {
    completed_word: "Word completed!",
    challenge_bluff_caught: result.replay.at(-1)?.matchingWordCount
      ? "Out of time!"
      : "Bluff caught!",
    challenge_bluff_folded: "Player folded!",
    challenge_proven_real: "Word proven!",
    timeout: "Time’s up!",
  }[result.reason];
  return (
    <section className="stage recap">
      <div className="window">
        <div className="verdict">
          <div>
            <div className="pixel">Round {result.roundNumber}</div>
            <h1>{verdict}</h1>
            <p className="muted">
              <RoundSummary result={result} />
            </p>
          </div>
          <div className="penalty">
            <div className="flex items-center gap-2">
              <Spirit
                color={snapshot.players.find((p) => p.id === result.strikePlayerId)?.accentColor}
                cheeky
              />
              {result.strikePlayerId === myId ? "You" : result.strikePlayerName}{" "}
              <b className="pink">+{result.strikeLetterEarned}</b>
            </div>
            <Strikes word={snapshot.rules.strikeWord} count={result.newStrikeCount} />
          </div>
        </div>
        {result.becameGhost && (
          <p className="mint mb-4">
            {result.strikePlayerId === myId
              ? "You’re a ghost! You can now see possible words and send reactions."
              : result.strikePlayerName + " became a ghost!"}
          </p>
        )}
        <RoundCountdown
          result={result}
          isHost={isHost}
          getSyncedNow={getSyncedNow}
          onNextRound={onNextRound}
          onTogglePause={onTogglePause}
        />
        <div className="spread">
          <h2>Round replay</h2>
          {(edges.left || edges.right) && (
            <div className="flex gap-2">
              <button
                className="icon-btn"
                aria-label="Earlier moves"
                disabled={!edges.left}
                onClick={() => replay.current?.scrollBy({ left: -replay.current.clientWidth * 0.8 })}
              >
                <ChevronLeft />
              </button>
              <button
                className="icon-btn"
                aria-label="Later moves"
                disabled={!edges.right}
                onClick={() => replay.current?.scrollBy({ left: replay.current.clientWidth * 0.8 })}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </div>
        <div ref={replay} className="replay" tabIndex={0} aria-label="Round moves">
          {!result.replay.length && <span className="muted">No letters played this round.</span>}
          {result.replay.map((move) => (
            <div key={move.step} className={move.wasBluffStart ? "bluff-start" : ""}>
              <div className="truncate">{move.playerName}</div>
              <small className="muted">
                +{move.letter.toUpperCase()} ·{" "}
                {move.step === 1 ? "start" : move.side === "left" ? "front" : "back"}
              </small>
              <b>
                {move.side === "right" && move.fragmentAfter.slice(0, -1).toUpperCase()}
                <span className={move.wasBluffStart ? "pink" : "mint"}>
                  {move.letter.toUpperCase()}
                </span>
                {move.side === "left" && move.fragmentAfter.slice(1).toUpperCase()}
              </b>
              <small className={move.matchingWordCount ? "mint" : "pink"}>
                {move.matchingWordCount
                  ? move.matchingWordCount.toLocaleString() +
                    (move.matchingWordCount === 1 ? " word" : " words")
                  : move.wasBluffStart
                    ? "Bluff starts"
                    : "0 words"}
              </small>
            </div>
          ))}
        </div>
        <Explorer result={result} />
      </div>
    </section>
  );
}

function RoundCountdown({
  result,
  isHost,
  getSyncedNow,
  onNextRound,
  onTogglePause,
}: Omit<RoundResultModalProps, "myId" | "snapshot"> & { result: RoundResult; isHost: boolean }) {
  const [remainingMs, setRemainingMs] = useState<number>(8000);
  const [initialDurationMs, setInitialDurationMs] = useState<number>(8000);

  useEffect(() => {
    if (result.paused || !result.nextRoundAt) return;
    const startRemaining = Math.max(1000, result.nextRoundAt - getSyncedNow());
    setInitialDurationMs(startRemaining);

    let rafId = 0;
    const tick = () => {
      const rem = Math.max(0, (result.nextRoundAt ?? 0) - getSyncedNow());
      setRemainingMs(rem);
      if (rem > 0) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [result.roundNumber, result.paused, result.nextRoundAt, getSyncedNow]);

  const countdownRatio =
    result.paused || !result.nextRoundAt
      ? 1
      : Math.max(0, Math.min(1, remainingMs / Math.max(1000, initialDurationMs)));

  return (
    <>
      <div className="track">
        <div className="mint" style={{ width: countdownRatio * 100 + "%" }} />
      </div>
      <div className="spread advance">
        <span>
          {result.paused ? "Timer paused" : `Next round in ${Math.ceil(remainingMs / 1000)}s`}
        </span>
        <button
          className="link ml-auto"
          onClick={() => {
            sfx.hoverTick();
            onTogglePause();
          }}
        >
          {result.paused ? (
            <>
              <Play />
              Resume
            </>
          ) : (
            <>
              <Pause />
              Pause
            </>
          )}
        </button>
        {isHost && (
          <button className="push primary" onClick={onNextRound}>
            Next round
            <ArrowRight />
          </button>
        )}
      </div>
    </>
  );
}
