import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Loader2, LogOut, RefreshCw } from "lucide-react";
import {
  DAILY_GOAL,
  DAILY_STRIKES,
  dailyPaths,
  dailyShare,
  playDaily,
  type DailyMove,
  type DailyPuzzle,
} from "@shared/daily";
import { MatchWord, Spirit, Strikes } from "./Arcade";
import { LetterControls } from "./LetterControls";
import { readProgress, SAVE_KEY } from "@src/lib/dailyProgress";
import { sfx } from "@src/lib/sfx";

export function DailyPuzzleView({ onLeave }: { onLeave: () => void }) {
  const [puzzle, setPuzzle] = useState<DailyPuzzle | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    async function load() {
      try {
        const response = await fetch("/api/daily", { cache: "no-store" });
        if (!response.ok) throw new Error();
        const data: DailyPuzzle = await response.json();
        if (!cancelled) setPuzzle(data);
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    if (!puzzle) return;
    const untilTomorrow = Date.parse(puzzle.date) + 86_400_000 - Date.now();
    if (untilTomorrow <= 0) return;
    const id = window.setTimeout(() => {
      setPuzzle(null);
      setAttempt((n) => n + 1);
    }, untilTomorrow + 1000);
    return () => window.clearTimeout(id);
  }, [puzzle]);

  return (
    <section className="stage daily">
      <div className="spread stage-title">
        <h1>Daily puzzle</h1>
        <button className="link leave" onClick={onLeave}>
          <LogOut /> Home
        </button>
      </div>
      {puzzle ? (
        <DailyBoard key={puzzle.date} puzzle={puzzle} onLeave={onLeave} />
      ) : (
        <div className="window board text-center" role="status">
          {failed ? (
            <>
              <p>Couldn’t load today’s puzzle.</p>
              <button className="link mx-auto mt-3" onClick={() => setAttempt(attempt + 1)}>
                <RefreshCw /> Try again
              </button>
            </>
          ) : (
            <>
              <Loader2 className="animate-spin mx-auto mb-2 mint" /> Loading today’s puzzle…
            </>
          )}
        </div>
      )}
    </section>
  );
}

function DailyBoard({ puzzle, onLeave }: { puzzle: DailyPuzzle; onLeave: () => void }) {
  const board = useMemo(() => dailyPaths(puzzle), [puzzle]);
  const [moves, setMoves] = useState(() => readProgress(puzzle));
  const [saveFailed, setSaveFailed] = useState(false);
  const [copy, setCopy] = useState<"ready" | "copied" | "manual">("ready");
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === SAVE_KEY) setMoves(readProgress(puzzle));
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [puzzle]);

  const game = playDaily(board, moves);
  const last = game.turns.at(-1);
  const { date, seed } = puzzle;
  const label = new Date(date).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  function play(side: DailyMove["side"], letter: string) {
    const next = [...moves, { side, letter: letter.toLowerCase() }];
    const result = playDaily(board, next);
    setMoves(next);
    if (result.won) sfx.victoryFanfare();
    else if (result.done) sfx.ghostChime();
    else if (result.strikes > game.strikes) sfx.rejectBuzz();
    else sfx.letterLock(result.fragment.length);
    try {
      localStorage.setItem(
        SAVE_KEY,
        JSON.stringify({ date, seed, moves: next, done: result.done }),
      );
    } catch {
      setSaveFailed(true);
    }
  }

  const share = dailyShare(date, game) + "\n" + window.location.origin + "/?daily";
  const feedback =
    last && last.outcome !== "safe"
      ? last.attempt.toUpperCase() +
        (last.outcome === "word" ? " is a word." : " has no safe path to eight letters.")
      : null;

  return (
    <div className="window board">
      <div className="spread daily-meta">
        <div className="flex items-center gap-3">
          <Spirit color="#ffd27d" cheeky />
          <div>
            <time className="pixel gold" dateTime={date}>
              {label}
            </time>
            <h2>
              {game.score} of {DAILY_GOAL} safe moves
            </h2>
          </div>
        </div>
        <Strikes word={DAILY_STRIKES} count={game.strikes} />
      </div>
      <div className="daily-progress" aria-hidden="true">
        {Array.from({ length: DAILY_GOAL }, (_, i) => (
          <i key={i} className={i < game.score ? "filled" : ""} />
        ))}
      </div>
      {game.done ? (
        <div className="daily-result">
          <h2 className={game.won ? "mint" : "pink"}>
            {game.won ? (game.strikes ? "Puzzle solved!" : "Perfect run!") : "Ghosted!"}
          </h2>
          <p>{feedback ?? "Five safe moves. You made it through!"}</p>
          <p className="muted">{game.won ? "Your letters fit inside" : "One possible word was"}</p>
          <b>
            <MatchWord word={board.paths.get(game.fragment)!} fragment={game.fragment} />
          </b>
          <div className="daily-trail" aria-label="Move history">
            {game.turns.map((turn, i) => (
              <span key={i} className={turn.outcome === "safe" ? "mint" : "pink"}>
                {turn.outcome === "safe" ? "✓" : "×"} {turn.attempt.toUpperCase()}
              </span>
            ))}
          </div>
          <div className="pair">
            <button className="push" onClick={onLeave}>
              Back to home
            </button>
            <button
              className="push primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(share);
                  setCopy("copied");
                } catch {
                  setCopy("manual");
                }
              }}
            >
              {copy === "copied" ? (
                <>
                  <Check /> Copied!
                </>
              ) : (
                <>
                  <Copy /> Share score
                </>
              )}
            </button>
          </div>
          {copy === "manual" && (
            <textarea
              autoFocus
              readOnly
              aria-label="Copy score manually"
              rows={4}
              value={share}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
          <small className="muted">
            Your score hides your letters. New puzzle at midnight UTC.
          </small>
        </div>
      ) : (
        <>
          <LetterControls
            fragment={game.fragment}
            latest={last?.outcome === "safe" ? last.side : undefined}
            enabled
            initialSide={last?.side}
            misses={game.turns.filter((turn) => turn.outcome !== "safe").map((turn) => turn.attempt)}
            onPlay={play}
          >
            <div className="instructions" role="status" key={moves.length}>
              {feedback ? (
                <b className="pink inline-block animate-shake-reject">
                  {feedback} +{DAILY_STRIKES[game.strikes - 1]}
                </b>
              ) : (
                <>Pick a + to choose an end, then play a letter.</>
              )}
            </div>
          </LetterControls>
          <p className="daily-rule">
            Build up to <strong>8 letters</strong> inside a longer word. Finish a word or hit a dead
            end and you take a strike. Three strikes and you’re a ghost.
          </p>
        </>
      )}
      {saveFailed && (
        <p className="pink mt-3" role="alert">
          Storage unavailable. Leaving will reset this puzzle.
        </p>
      )}
    </div>
  );
}
