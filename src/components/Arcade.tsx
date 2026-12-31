import { useEffect, useRef, type ReactNode } from "react";
import type { GhostEmote, RoundResult } from "@shared/protocol";
import { Eye, Flame, Ghost, ShieldAlert, Skull, X, Zap } from "lucide-react";
import { sfx } from "@src/lib/sfx";

// Each unit is one pixel in the original lettering.
const letters = [
  "M2 0H11V1H12V2H13V4H5V12H8V10H7V7H13V14H12V15H11V16H2V15H1V14H0V2H1V1H2Z",
  "M0 0H5V6H8V0H13V16H8V10H5V16H0Z",
  "M4 0H10V1H12V2H13V4H14V16H11V15H10V14H9V15H8V16H6V15H5V14H4V15H3V16H0V4H1V2H2V1H4Z M3 5H5V10H3Z M9 5H11V10H9Z",
  "M2 0H13V4H5V6H11V7H12V8H13V14H12V15H11V16H0V12H8V10H2V9H1V8H0V2H1V1H2Z",
  "M0 0H13V4H9V16H4V4H0Z",
  "M0 0H12V4H5V6H11V10H5V12H12V16H0Z",
  "M0 0H10V1H11V2H12V3H13V13H12V14H11V15H10V16H0Z M5 4H8V12H5Z",
];
const positions = [0, 15, 30, 46, 61, 76, 90];

export function Title() {
  return (
    <h1 className="game-title" aria-label="Ghosted">
      <svg viewBox="-2 -2 107 23" aria-hidden="true" shapeRendering="crispEdges">
        <defs>
          <linearGradient id="ice" x2="0" y2="1">
            <stop stopColor="white" />
            <stop offset=".62" stopColor="#f8f6ff" />
            <stop offset=".62" stopColor="#dedaff" />
            <stop offset=".88" stopColor="#d0c8ff" />
            <stop offset=".88" stopColor="#b6a4ff" />
          </linearGradient>
        </defs>
        {letters.map((path, i) => (
          <g
            key={i}
            transform={`translate(${positions[i]} 0)`}
            fillRule="evenodd"
            onMouseEnter={() => sfx.hoverTick()}
            onClick={() => sfx.letterLock(i + 1)}
          >
            <path
              d={path}
              transform="translate(0 3)"
              stroke="#10082d"
              strokeWidth="2"
              fill="#10082d"
            />
            <path
              d={path}
              transform="translate(0 2)"
              stroke="#120932"
              strokeWidth="2"
              fill="#5125a5"
            />
            <path d={path} transform="translate(0 2)" fill="#602ec4" />
            <path d={path} transform="translate(0 1)" fill="#9873fa" />
            <path d={path} fill="url(#ice)" />
          </g>
        ))}
      </svg>
    </h1>
  );
}

export function Spirit({
  color = "#62ffdb",
  cheeky = false,
}: {
  color?: string;
  cheeky?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 26"
      className="spirit"
      shapeRendering="crispEdges"
      style={{ color }}
    >
      <path
        fill="#130d32"
        d="M9 0H18V1H21V3H23V5H24V8H25V12H27V13H28V17H27V18H25V24H24V25H20V24H18V23H17V25H15V26H11V25H10V23H8V24H6V25H2V23H3V20H4V17H1V16H0V13H1V12H3V11H4V7H5V5H6V3H8V1H9Z"
      />
      <path
        fill="currentColor"
        d="M9 2H11V1H18V2H20V3H21V4H22V6H23V8H24V13H26V14H27V16H26V17H24V23H23V24H21V23H19V22H16V24H14V25H12V24H11V22H7V23H5V24H3V23H4V20H5V16H2V15H1V13H3V12H5V8H6V6H7V4H9Z"
      />
      <path
        fill="#4a1f96"
        opacity=".32"
        d="M22 6H23V8H24V13H26V14H27V16H26V17H24V23H23V24H21V23H19V22H16V24H14V25H12V24H11V22H7V23H5V24H3V23H4V20H7V19H11V20H13V21H15V19H19V18H21V15H22Z"
      />
      <path fill="white" opacity=".72" d="M7 9V6H8V5H9V4H11V3H16V4H12V5H10V7H9V9Z" />
      <g fill="#1b113b">
        {cheeky ? (
          <path d="M8 9H10V10H12V11H13V13H10V12H8ZM19 9H21V12H19V13H16V11H17V10H19ZM12 14H18V16H17V18H13V17H12Z" />
        ) : (
          <path d="M9 9H12V14H9ZM18 9H21V14H18ZM13 14H17V17H16V18H14V17H13Z" />
        )}
      </g>
      <path fill="#ff86ab" d="M7 14H10V15H7ZM20 14H23V15H20Z" />
      {cheeky && <path fill="#ff819f" d="M14 16H17V18H16V19H14Z" />}
    </svg>
  );
}

export function Popup({
  title,
  children,
  close,
  className = "",
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className ? `window popup ${className}` : "window popup"}
      aria-labelledby="popup-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <div className="spread">
          <h2 id="popup-title">{title}</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

const reactions: Record<string, typeof Skull> = {
  "BLUFF!": Skull,
  SPOOKY: Ghost,
  CAP: ShieldAlert,
  SUS: Eye,
  COOKING: Flame,
  "TRAP!": Zap,
};

export function Reaction({ label }: { label: string }) {
  const Icon = reactions[label] ?? Ghost;
  return <Icon size={19} aria-hidden="true" />;
}

export function Emotes({ items }: { items: GhostEmote[] }) {
  if (!items.length) return null;
  return (
    <div aria-hidden className="emotes">
      {items.map((e) => (
        <span key={e.id} className={e.x < 50 ? "from-left" : "from-right"}>
          <Reaction label={e.label} />
          {e.label}
          <span className="truncate">{e.senderName}</span>
        </span>
      ))}
    </div>
  );
}

export function Strikes({ word, count }: { word: string; count: number }) {
  return (
    <div className="strikes" aria-label={`${count} of ${word.length} strikes`}>
      {word.split("").map((ch, i) => (
        <span key={i} className={i < count ? "hit" : ""}>
          {ch}
        </span>
      ))}
    </div>
  );
}

export function MatchWord({ word, fragment }: { word: string; fragment: string }) {
  const value = word.toUpperCase();
  const index = value.indexOf(fragment.toUpperCase());
  if (index < 0 || !fragment) return <>{value}</>;
  return (
    <>
      {value.slice(0, index)}
      <span className="mint">{value.slice(index, index + fragment.length)}</span>
      {value.slice(index + fragment.length)}
    </>
  );
}

export function RoundSummary({ result }: { result: RoundResult }) {
  const name = result.strikePlayerName;
  const fragment = result.finalFragment.toUpperCase();
  const word = (result.triggerWord ?? fragment).toUpperCase();
  switch (result.reason) {
    case "completed_word":
      return (
        <>
          {name} completed <b className="pink">{word}</b>.
        </>
      );
    case "challenge_bluff_caught":
      return (
        <>
          {name} couldn’t prove a word containing <b>{fragment}</b> in time.
        </>
      );
    case "challenge_bluff_folded":
      return (
        <>
          {name} folded when challenged on <b>{fragment}</b>.
        </>
      );
    case "challenge_proven_real":
      return (
        <>
          {result.accusedName} proved{" "}
          <b>
            <MatchWord word={word} fragment={fragment} />
          </b>
          . {name} lost the challenge.
        </>
      );
    case "timeout":
      return (
        <>
          {name} ran out of time{" "}
          {fragment ? (
            <>
              on <b>{fragment}</b>
            </>
          ) : (
            "before playing a letter"
          )}
          .
        </>
      );
  }
}

export function Explorer({ result }: { result: RoundResult }) {
  return (
    <div className="explorer">
      <div className="spread">
        <h2>Word explorer</h2>
        <span className="muted">
          {result.totalMatchingWords.toLocaleString()}{" "}
          {result.totalMatchingWords === 1 ? "match" : "matches"}
        </span>
      </div>
      {result.explorerFragment && result.explorerFragment !== result.finalFragment && (
        <p className="muted mt-2">
          No words fit <b className="pink">{result.finalFragment.toUpperCase()}</b>. These fit
          the last playable letters, <b className="mint">{result.explorerFragment.toUpperCase()}</b>.
        </p>
      )}
      {result.explorerWords.length ? (
        <div className="chips">
          {result.explorerWords.slice(0, 16).map((item) => (
            <b key={item.word}>
              <MatchWord word={item.word} fragment={result.explorerFragment} />
              {!item.isCommon && (
                <sup className="gold" title="Rare word">
                  ✦
                </sup>
              )}
            </b>
          ))}
        </div>
      ) : (
        <p className="muted">
          {result.explorerFragment
            ? `No words contain “${result.explorerFragment.toUpperCase()}”.`
            : "No letters played yet."}
        </p>
      )}
      {result.explorerWords.some((item) => !item.isCommon) && (
        <small className="muted">
          <span className="gold">✦</span> Rare word
        </small>
      )}
    </div>
  );
}
