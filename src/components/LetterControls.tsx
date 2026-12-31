import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Delete } from "lucide-react";
import type { CursorTell, Side } from "@shared/protocol";
import { sfx } from "@src/lib/sfx";

interface LetterControlsProps {
  fragment: string;
  latest?: Side;
  initialSide?: Side;
  misses?: string[];
  enabled: boolean;
  showKeyboard?: boolean;
  tell?: CursorTell | null;
  onTell?: (side: Side, letter: string | null) => void;
  onPlay: (side: Side, letter: string) => void;
  onChallenge?: () => void;
  children: ReactNode;
}

export function LetterControls({
  fragment,
  latest,
  initialSide = "right",
  misses,
  enabled,
  showKeyboard = true,
  tell,
  onTell,
  onPlay,
  onChallenge,
  children,
}: LetterControlsProps) {
  const [selected, setSelected] = useState<Side>(initialSide);
  const [hover, setHover] = useState<string | null>(null);
  const side = enabled ? selected : tell?.side;
  const preview = enabled ? hover : tell?.letter?.toUpperCase();
  const length = fragment.length;
  const newest = latest === "left" ? 0 : latest === "right" ? length - 1 : -1;

  useEffect(() => {
    if (!enabled) setHover(null);
    if (!length) setSelected("right");
  }, [enabled, length]);

  useEffect(() => {
    if (enabled) onTell?.(selected, hover);
  }, [enabled, length, selected, hover, onTell]);

  function select(end: Side) {
    if (!enabled || !length || selected === end) return;
    sfx.hoverTick();
    setSelected(end);
  }

  function alreadyTried(letter: string) {
    if (!misses?.length) return false;
    const attempt = selected === "left" ? letter + fragment : fragment + letter;
    return misses.includes(attempt.toLowerCase());
  }

  function play(letter: string) {
    if (!enabled || alreadyTried(letter)) return;
    sfx.unlock();
    setHover(null);
    onPlay(length ? selected : "right", letter);
  }

  useEffect(() => {
    if (!enabled) return;
    function handleKey(event: KeyboardEvent) {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing)
        return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, dialog, [contenteditable=true]")) return;
      const { key } = event;
      if (key === "ArrowLeft" || key === "ArrowRight") {
        const next = key === "ArrowLeft" ? "left" : "right";
        select(next);
        if (target?.classList.contains("slot")) {
          document.querySelector<HTMLButtonElement>(`[data-side="${next}"]`)?.focus();
        }
      } else if (/^[a-z]$/i.test(key)) {
        play(key.toUpperCase());
      } else if (
        onChallenge &&
        (key === "!" ||
          (key === " " &&
            (!target?.matches("button:focus-visible") || target.classList.contains("slot"))))
      ) {
        onChallenge();
      } else {
        return;
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  });

  function slot(end: Side) {
    const active = side === end || (!length && enabled);
    return (
      <button
        data-side={end}
        title={end === "left" ? "Add to front (←)" : "Add to back (→)"}
        className={`slot ${active ? (enabled ? "selected" : "tell") : ""}`}
        aria-label={end === "left" ? "Insert letter at front" : "Insert letter at back"}
        aria-pressed={active}
        disabled={!enabled || !length}
        onClick={() => select(end)}
      >
        <span>{active && preview ? preview : "+"}</span>
        {enabled && length > 0 && (
          <small>{end === "left" ? "← Front" : "Back →"}</small>
        )}
      </button>
    );
  }

  return (
    <>
      <span className="sr-only" role="status">
        {length ? `Letters: ${fragment.toUpperCase().split("").join(" ")}` : "Board empty"}
        {enabled && length > 0 && (selected === "left" ? ". Adding to front" : ". Adding to back")}
      </span>
      <div
        className="tiles"
        style={{ "--tile-count": length + 2 } as CSSProperties}
      >
        {length > 0 && slot("left")}
        {fragment
          .toUpperCase()
          .split("")
          .map((ch, i) => (
            <b
              aria-hidden="true"
              key={i === newest ? `new-${length}` : i}
              className={i === newest ? "latest animate-tile-pop" : ""}
            >
              {ch}
            </b>
          ))}
        {slot("right")}
      </div>
      {children}
      {showKeyboard && (
        <LetterKeyboard
          enabled={enabled}
          preview={preview}
          onHover={setHover}
          isMiss={alreadyTried}
          onLetter={play}
        />
      )}
    </>
  );
}

interface LetterKeyboardProps {
  enabled?: boolean;
  preview?: string | null;
  isMiss?: (letter: string) => boolean;
  onHover?: (letter: string | null) => void;
  onLetter: (letter: string) => void;
  onDelete?: () => void;
}

export function LetterKeyboard({
  enabled = true,
  preview,
  isMiss,
  onHover,
  onLetter,
  onDelete,
}: LetterKeyboardProps) {
  return (
    <div className="keyboard">
      {["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"].map((row, i) => (
        <div key={row}>
          {[...row].map((letter) => {
            const miss = isMiss?.(letter);
            return (
              <button
                type="button"
                key={letter}
                disabled={!enabled || miss}
                data-miss={miss || undefined}
                title={miss ? "Already tried on this end" : undefined}
                className={preview === letter ? (enabled ? "selected" : "tell") : ""}
                onPointerEnter={(event) => {
                  if (onHover && enabled && event.pointerType !== "touch" && !miss) {
                    onHover(letter);
                    sfx.hoverTick();
                  }
                }}
                onPointerLeave={() => onHover?.(null)}
                onClick={() => onLetter(letter)}
              >
                {letter}
              </button>
            );
          })}
          {i === 2 && onDelete && (
            <button type="button" className="erase" onClick={onDelete} aria-label="Backspace">
              <Delete size={19} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
