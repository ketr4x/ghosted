import { useEffect, useRef, useState } from "react";
import { Flag, Swords } from "lucide-react";
import { Spirit } from "./Arcade";
import type { ChallengeRejectionReason, RoomSnapshot } from "@shared/protocol";
import { SpectralHud } from "@src/components/SpectralHud";
import { LetterKeyboard } from "./LetterControls";
import { TurnTimer } from "./TurnTimer";
import { sfx } from "@src/lib/sfx";

interface ChallengeTheaterProps {
  snapshot: RoomSnapshot;
  myId: string | null;
  getSyncedNow: () => number;
  onTyping: (text: string) => void;
  onSubmitWord: (word: string) => void;
  onFold: () => void;
  onSendGhostEmote: (emoji: string) => void;
}

function rejectionLabel(
  reason: ChallengeRejectionReason,
  fragment: string,
  minLen: number,
): string {
  switch (reason) {
    case "not_in_dictionary":
      return "NOT IN DICTIONARY";
    case "missing_fragment":
      return `MUST CONTAIN "${fragment}"`;
    case "too_short":
      return `TOO SHORT — NEED ${minLen}+ LETTERS`;
  }
}

export function ChallengeTheater({
  snapshot,
  myId,
  getSyncedNow,
  onTyping,
  onSubmitWord,
  onFold,
  onSendGhostEmote,
}: ChallengeTheaterProps) {
  const challenge = snapshot.challenge;
  const isAccused = Boolean(challenge && myId === challenge.accusedId);
  const me = snapshot.players.find((p) => p.id === myId) ?? null;

  const [localInput, setLocalInput] = useState(challenge?.typedText ?? "");
  const [rejectionVisible, setRejectionVisible] = useState(false);

  const [touch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Sync local input on challenge start & autofocus for accused
  useEffect(() => {
    setLocalInput(challenge?.typedText ?? "");
    if (isAccused) {
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 30);
      return () => window.clearTimeout(id);
    }
  }, [challenge?.startedAt, isAccused]);

  // Show shake + rejection buzzer pill for 2.4s after a rejected submission
  useEffect(() => {
    const rej = challenge?.lastRejection;
    if (!rej) {
      setRejectionVisible(false);
      return;
    }
    const age = getSyncedNow() - rej.at;
    if (age >= 2400) {
      setRejectionVisible(false);
      return;
    }
    setRejectionVisible(true);
    const input = inputRef.current;
    if (input && input.value.toUpperCase() === rej.word.toUpperCase()) input.select();
    const id = window.setTimeout(
      () => {
        setRejectionVisible(false);
      },
      Math.max(200, 2400 - age),
    );
    return () => window.clearTimeout(id);
  }, [challenge?.lastRejection?.at, getSyncedNow]);

  if (!challenge) return null;

  const displayWord = (isAccused ? localInput : challenge.typedText).toUpperCase();
  const fragment = challenge.fragment.toUpperCase();
  const matchStart = fragment.length > 0 ? displayWord.indexOf(fragment) : -1;
  const hasFragment = matchStart !== -1;
  const handleInputChange = (raw: string) => {
    const cleaned = raw
      .toUpperCase()
      .replace(/[^A-Z]/g, "")
      .slice(0, 24);
    setRejectionVisible(false);
    setLocalInput(cleaned);
    onTyping(cleaned);
  };

  function editWord(letter: string) {
    const input = inputRef.current;
    if (!input) return;
    const start = input.selectionStart ?? localInput.length;
    const end = input.selectionEnd ?? start;
    const from = !letter && start === end ? Math.max(0, start - 1) : start;
    handleInputChange(localInput.slice(0, from) + letter + localInput.slice(end));
    input.focus({ preventScroll: true });
    const pos = from + letter.length;
    requestAnimationFrame(() => input.setSelectionRange(pos, pos));
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAccused || localInput.trim().length === 0) return;
    sfx.unlock();
    onSubmitWord(localInput);
    inputRef.current?.focus();
  };

  const chars = displayWord.split("");
  const needed = snapshot.rules.minWordLength - chars.length;

  return (
    <section className={isAccused && touch ? "stage challenge touch-proof" : "stage challenge"}>
      <div className="window">
        <TurnTimer
          title="Challenge!"
          tone="pink"
          deadline={challenge.deadlineAt}
          duration={challenge.deadlineAt - challenge.startedAt}
          getSyncedNow={getSyncedNow}
        />
        <div className="versus">
          <div>
            <Spirit
              color={snapshot.players.find((p) => p.id === challenge.challengerId)?.accentColor}
              cheeky
            />
            {challenge.challengerId === myId ? "You" : challenge.challengerName}
          </div>
          <Swords size={32} className="pink" />
          <div>
            <Spirit
              color={snapshot.players.find((p) => p.id === challenge.accusedId)?.accentColor}
            />
            {isAccused ? "You" : challenge.accusedName}
          </div>
        </div>
        <h3>
          {isAccused ? "Type a word" : challenge.accusedName + " must prove a word"} containing{" "}
          <b className="mint">{fragment}</b>
        </h3>
        <div className={`typed ${rejectionVisible ? "animate-shake-reject" : ""}`}>
          {!chars.length ? (
            <span className="muted">
              {isAccused ? `Type ${snapshot.rules.minWordLength}+ letters` : "Waiting for a word…"}
            </span>
          ) : (
            chars.map((ch, i) => (
              <b
                key={i}
                className={
                  hasFragment && i >= matchStart && i < matchStart + fragment.length ? "latest" : ""
                }
              >
                {ch}
              </b>
            ))
          )}
        </div>
        <div className="hint" role="status">
          {rejectionVisible && challenge.lastRejection ? (
            <span className="pink">
              {challenge.lastRejection.word.toUpperCase()} ·{" "}
              {rejectionLabel(
                challenge.lastRejection.reason,
                fragment,
                snapshot.rules.minWordLength,
              )}
            </span>
          ) : isAccused && displayWord && needed > 0 ? (
            <span>{needed} more letter{needed === 1 ? "" : "s"} needed</span>
          ) : isAccused && displayWord && !hasFragment ? (
            <span className="gold">Keep {fragment} together in your word.</span>
          ) : hasFragment ? (
            <span className="mint">Contains {fragment}</span>
          ) : (
            "Everyone can see the word as it’s typed."
          )}
        </div>
        {isAccused ? (
          <form onSubmit={handleSubmit}>
            <div className="entry">
              <input
                ref={inputRef}
                inputMode={touch ? "none" : "text"}
                enterKeyHint="go"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={localInput}
                onChange={(e) => handleInputChange(e.target.value)}
                placeholder={`Enter ${snapshot.rules.minWordLength}+ letters`}
                aria-label="Prove a word"
              />
            </div>
            {touch && <LetterKeyboard onLetter={editWord} onDelete={() => editWord("")} />}
            <div className="pair">
              <button type="button" className="push" onClick={onFold}>
                <Flag />
                Fold
              </button>
              <button disabled={!localInput} className="push primary">
                Prove word
              </button>
            </div>
          </form>
        ) : (
          <p className="muted">
            If the word is valid, {challenge.challengerName} takes a strike. Otherwise,{" "}
            {challenge.accusedName} does.
          </p>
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
