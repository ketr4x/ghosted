import { useEffect, useState } from "react";
import { ArrowRight, Pause, Play } from "lucide-react";
import { Explorer, Spirit, Strikes } from "./Arcade";
import type { RoomSnapshot } from "@shared/protocol";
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

  const [remainingMs, setRemainingMs] = useState<number>(8000);
  const [initialDurationMs, setInitialDurationMs] = useState<number>(8000);

  useEffect(() => {
    if (!result || result.paused || !result.nextRoundAt) return;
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
  }, [result?.roundNumber, result?.paused, result?.nextRoundAt, getSyncedNow]);

  if (!result) return null;

  const verdict = {
    completed_word: "Word completed!",
    challenge_bluff_caught: "Bluff caught!",
    challenge_bluff_folded: "Bluffer folded!",
    challenge_proven_real: "Word proven!",
    timeout: "Time’s up!",
  }[result.reason];
  const countdownRatio =
    result.paused || !result.nextRoundAt
      ? 1
      : Math.max(0, Math.min(1, remainingMs / Math.max(1000, initialDurationMs)));

  const subtitleText = (() => {
    switch (result.reason) {
      case "completed_word":
        return `${result.strikePlayerName} completed "${result.triggerWord ?? result.finalFragment}".`;
      case "challenge_bluff_caught":
        return `${result.challengerName ?? "Challenger"} caught ${result.accusedName ?? result.strikePlayerName} bluffing on "${result.finalFragment}".`;
      case "challenge_bluff_folded":
        return `${result.accusedName ?? result.strikePlayerName} folded under challenge on "${result.finalFragment}".`;
      case "challenge_proven_real":
        return `${result.accusedName ?? "Accused"} proved "${result.triggerWord ?? result.finalFragment}"! ${result.strikePlayerName} takes the strike.`;
      case "timeout":
        return `${result.strikePlayerName} ran out of time on "${result.finalFragment || "opening move"}".`;
    }
  })();

  return (
    <section className="stage recap">
      <div className="window">
        <div className="verdict">
          <div>
            <div className="pixel">Round {result.roundNumber}</div>
            <h1>{verdict}</h1>
            <p className="muted">{subtitleText}</p>
          </div>
          <div className="penalty">
            <div className="flex items-center gap-2">
              <Spirit color="#ff9ace" cheeky />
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
        <h2>Bluff replay</h2>
        <div className="replay">
          {!result.replay.length && <span className="muted">No letters played this round.</span>}
          {result.replay.map((move) => (
            <div key={move.step}>
              <div className="truncate">{move.playerName}</div>
              <small className="muted">
                +{move.letter.toUpperCase()} · {move.side === "left" ? "front" : "back"}
              </small>
              <b>{move.fragmentAfter.toUpperCase()}</b>
              <small className={move.matchingWordCount ? "mint" : "pink"}>
                {move.matchingWordCount
                  ? move.matchingWordCount.toLocaleString() + " words"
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
