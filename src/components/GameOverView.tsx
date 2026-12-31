import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Crown, RotateCcw, Trophy } from "lucide-react";
import { Explorer, RoundSummary, Spirit, Strikes } from "./Arcade";
import { GoogleMark } from "./ProfileModal";
import type { PlayerState, RoomSnapshot } from "@shared/protocol";
import { sfx } from "@src/lib/sfx";

interface GameOverViewProps {
  snapshot: RoomSnapshot;
  myId: string | null;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
  onLeave: () => void;
  onOpenStats?: () => void;
  onSignIn?: () => void;
}

interface MatchAward {
  title: string;
  playerName: string;
  metric: string;
  accent: string;
}

function computeAwards(players: PlayerState[]): MatchAward[] {
  const awards: MatchAward[] = [];

  const topBluffer = [...players].sort(
    (a, b) => b.stats.bluffsSurvived - a.stats.bluffsSurvived,
  )[0];
  if (topBluffer && topBluffer.stats.bluffsSurvived > 0) {
    awards.push({
      title: "Best Bluffer",
      playerName: topBluffer.name,
      metric: `${topBluffer.stats.bluffsSurvived} bluff${topBluffer.stats.bluffsSurvived === 1 ? "" : "s"} survived`,
      accent: "#c5a5ff",
    });
  }

  const challengeAce = [...players].sort(
    (a, b) => b.stats.challengesWon - a.stats.challengesWon,
  )[0];
  if (challengeAce && challengeAce.stats.challengesWon > 0) {
    awards.push({
      title: "Challenge Ace",
      playerName: challengeAce.name,
      metric: `${challengeAce.stats.challengesWon} challenge${challengeAce.stats.challengesWon === 1 ? "" : "s"} won`,
      accent: "#68ffdb",
    });
  }

  const mostLetters = [...players].sort((a, b) => b.stats.lettersPlayed - a.stats.lettersPlayed)[0];
  if (mostLetters && mostLetters.stats.lettersPlayed > 0) {
    awards.push({
      title: "Most Letters",
      playerName: mostLetters.name,
      metric: `${mostLetters.stats.lettersPlayed} letter${mostLetters.stats.lettersPlayed === 1 ? "" : "s"} played`,
      accent: "#ffb800",
    });
  }

  const wordMagnet = [...players].sort(
    (a, b) => b.stats.wordsCompleted - a.stats.wordsCompleted,
  )[0];
  if (wordMagnet && wordMagnet.stats.wordsCompleted > 0) {
    awards.push({
      title: "Word Magnet",
      playerName: wordMagnet.name,
      metric: `${wordMagnet.stats.wordsCompleted} trap word${wordMagnet.stats.wordsCompleted === 1 ? "" : "s"}`,
      accent: "#ff83ac",
    });
  }

  return awards;
}

export function GameOverView({
  snapshot,
  myId,
  onPlayAgain,
  onReturnToLobby,
  onLeave,
  onOpenStats,
  onSignIn,
}: GameOverViewProps) {
  const [showExplorer, setShowExplorer] = useState(false);

  const me = snapshot.players.find((p) => p.id === myId) ?? null;
  const isHost = Boolean(me?.isHost);
  const contestants = useMemo(
    () => snapshot.players.filter((p) => p.role === "player"),
    [snapshot.players],
  );

  const canRematch = contestants.filter((p) => p.connected).length >= 2;
  const winner =
    contestants.find((p) => p.id === snapshot.winnerId) ??
    contestants.find((p) => p.status === "alive") ??
    contestants[0] ??
    null;

  const sortedBoard = useMemo(() => {
    return [...contestants].sort((a, b) => {
      if (a.id === winner?.id) return -1;
      if (b.id === winner?.id) return 1;
      if (a.strikes !== b.strikes) return a.strikes - b.strikes;
      return b.stats.lettersPlayed - a.stats.lettersPlayed;
    });
  }, [contestants, winner?.id]);

  const awards = useMemo(() => computeAwards(contestants), [contestants]);
  const finalResult = snapshot.roundResult;

  return (
    <section className="stage end">
      <div className="window">
        <div className="winner">
          <Crown size={38} className="gold" />
          <Spirit color={winner?.accentColor} />
          <span className="pixel">Last one standing</span>
          <h1>
            {winner?.id === myId ? "You win!" : winner ? winner.name + " wins!" : "Game over"}
          </h1>
          {finalResult && (
            <p className="muted">
              <RoundSummary result={finalResult} />
            </p>
          )}
        </div>
        <div className="pair">
          <button className="push" onClick={onLeave}>
            Leave Room
          </button>
          {isHost ? (
            <button
              className="push primary"
              onClick={() => {
                sfx.unlock();
                if (canRematch) onPlayAgain();
                else onReturnToLobby();
              }}
            >
              <RotateCcw />
              {canRematch ? "Play Again" : "Back to lobby"}
            </button>
          ) : (
            <p className="muted self-center">Waiting for the host…</p>
          )}
        </div>
        {isHost && canRematch && (
          <button className="link mx-auto mb-4" onClick={onReturnToLobby}>
            Back to lobby
          </button>
        )}
        {isHost && !canRematch && (
          <p className="muted text-center mb-4">Invite another player or add a bot in the lobby.</p>
        )}
        {!!awards.length && (
          <div className="awards">
            {awards.map((a) => (
              <div key={a.title}>
                <b style={{ color: a.accent }}>{a.title}</b>
                <strong>{a.playerName}</strong>
                <small>{a.metric}</small>
              </div>
            ))}
          </div>
        )}
        <h2>Final standings</h2>
        {sortedBoard.map((player, i) => (
          <div className="standing" key={player.id}>
            <strong className={i === 0 ? "gold" : "muted"}>#{i + 1}</strong>
            <Spirit color={player.accentColor} />
            <div className="min-w-0">
              <b>
                {player.name}
                {player.id === myId && " (you)"}
              </b>
              <Strikes word={snapshot.rules.strikeWord} count={player.strikes} />
            </div>
            <small>
              Won {player.stats.challengesWon} of{" "}
              {player.stats.challengesWon + player.stats.challengesLost} challenges
              <br />
              {player.stats.bluffsSurvived} bluff{player.stats.bluffsSurvived === 1 ? "" : "s"}{" "}
              survived · {player.stats.wordsCompleted} word
              {player.stats.wordsCompleted === 1 ? "" : "s"} completed
            </small>
          </div>
        ))}
        {finalResult && (
          <>
            <button
              className="link mt-3"
              aria-expanded={showExplorer}
              onClick={() => setShowExplorer((v) => !v)}
            >
              Final round words {showExplorer ? <ChevronUp /> : <ChevronDown />}
            </button>
            {showExplorer && <Explorer result={finalResult} />}
          </>
        )}
        {(onOpenStats || onSignIn) && (
          <div className="mt-4 pt-3 border-t border-[#413561] flex justify-center">
            {onOpenStats ? (
              <button className="link" onClick={onOpenStats}>
                <Trophy /> View your lifetime stats
              </button>
            ) : (
              onSignIn && (
                <button className="link" onClick={onSignIn}>
                  <GoogleMark /> Sign in with Google to save stats
                </button>
              )
            )}
          </div>
        )}
      </div>
    </section>
  );
}
