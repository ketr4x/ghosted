import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { MatchWord, Reaction } from "./Arcade";
import { EMOTE_COOLDOWN_MS, GHOST_EMOTE_OPTIONS, type SpectralIntel } from "@shared/protocol";
import { sfx } from "@src/lib/sfx";

interface SpectralHudProps {
  intel: SpectralIntel;
  isGhost: boolean;
  onSendEmote: (emoji: string) => void;
}

export function SpectralHud({ intel, isGhost, onSendEmote }: SpectralHudProps) {
  const [peekOpen, setPeekOpen] = useState(false);
  const [lastEmoteEmoji, setLastEmoteEmoji] = useState<string | null>(null);

  const count = intel.matchingWordCount;
  const isBluff = intel.isDeadEnd || (intel.fragment.length > 0 && count === 0);
  const isDanger = !isBluff && count > 0 && count <= 5;

  const history = intel.historyCounts.slice(-6);

  useEffect(() => {
    if (!lastEmoteEmoji) return;
    const id = window.setTimeout(() => setLastEmoteEmoji(null), EMOTE_COOLDOWN_MS);
    return () => window.clearTimeout(id);
  }, [lastEmoteEmoji]);

  const handleEmote = (emoji: string) => {
    sfx.hoverTick();
    onSendEmote(emoji);
    setLastEmoteEmoji(emoji);
  };

  return (
    <section className="spectate" aria-label="Spectral intel">
      <div className="spread">
        <div>
          <span className="pixel">{isGhost ? "Ghost" : "Spectator"}</span>
          <h2 className={isBluff ? "pink" : isDanger ? "gold" : "mint"}>
            {count.toLocaleString()} {count === 1 ? "match" : "matches"}
            {isBluff && " · Bluff!"}
          </h2>
        </div>
        <button className="link" aria-expanded={peekOpen} onClick={() => setPeekOpen(!peekOpen)}>
          {peekOpen ? (
            <>
              Hide words
              <ChevronUp />
            </>
          ) : (
            <>
              Peek words
              <ChevronDown />
            </>
          )}
        </button>
      </div>
      <div className="muted mt-2">{history.map((n) => n.toLocaleString()).join(" → ")}</div>
      {peekOpen && (
        <div className="chips">
          {isBluff
            ? "No possible words."
            : !intel.sampleWords.length
              ? "Waiting for the first letter…"
              : intel.sampleWords.slice(0, 4).map((w) => (
                  <b key={w}>
                    <MatchWord word={w} fragment={intel.fragment} />
                  </b>
                ))}
        </div>
      )}
      <div className="reactions">
        {GHOST_EMOTE_OPTIONS.map((opt) => (
          <button
            key={opt.emoji}
            disabled={Boolean(lastEmoteEmoji)}
            onClick={() => handleEmote(opt.emoji)}
            className={lastEmoteEmoji === opt.emoji ? "animate-tile-pop" : ""}
            title={opt.label}
            aria-label={opt.label}
          >
            <Reaction label={opt.label} /> <span>{opt.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
