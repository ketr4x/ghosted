import { useState } from "react";
import { DEFAULT_ROOM_RULES, type RoomRules, type Side } from "@shared/protocol";
import { sfx } from "@src/lib/sfx";
import { MatchWord, Popup } from "./Arcade";

export function HowToPlay({
  rules = DEFAULT_ROOM_RULES,
  close,
}: {
  rules?: RoomRules;
  close: () => void;
}) {
  const [choice, setChoice] = useState<Side | null>(null);
  const five = rules.minWordLength === 5;
  const fragment = five ? "RACE" : "RAN";
  const safe = five ? "right" : "left";
  const word = five ? "RACETRACK" : "TRANSIT";
  const success = choice === safe;
  const attempt = choice === "left" ? "T" + fragment : fragment + "T";

  function end(side: Side) {
    const picked = side === choice;
    return (
      <button
        aria-label={side === "left" ? "Add T to the front" : "Add T to the back"}
        aria-pressed={picked}
        className={side === safe ? "" : "miss"}
        onClick={() => {
          sfx.unlock();
          if (side === safe) sfx.letterLock(rules.minWordLength);
          else sfx.rejectBuzz();
          setChoice(side);
        }}
      >
        {picked ? "T" : "+"}
      </button>
    );
  }

  return (
    <Popup title="How to play" close={close}>
      <div className="lesson">
        <strong>Where would you put the <span className="mint">T</span>?</strong>
        <div className="example">
          {end("left")}
          {[...fragment].map((letter) => <b key={letter}>{letter}</b>)}
          {end("right")}
        </div>
        <div role="status" className={!choice ? "muted" : success ? "mint" : "pink"}>
          {!choice ? (
            <>Tap either + to try a move. Avoid finishing a word.</>
          ) : success ? (
            <>Safe! You can prove <b className="text-white"><MatchWord word={word} fragment={attempt} /></b> if challenged.</>
          ) : (
            <><b>{attempt}</b> is a word. That’s a strike! Try the other end.</>
          )}
        </div>
      </div>
      <ol className="rules">
        <li>
          <b>Add a letter.</b> Pick an end with + or ← →, then tap or type a letter.
          You have {rules.turnSeconds} seconds.
        </li>
        <li>
          <b>Avoid a strike.</b> Don’t run out of time or finish a word of{" "}
          {rules.minWordLength} or more letters.
        </li>
        <li>
          <b>Suspect a bluff?</b> Press Space or tap Challenge. The last player has{" "}
          {rules.challengeSeconds} seconds to type a word containing the exact sequence.
          If they succeed, you take a strike. If they fail, they do.
        </li>
        <li>
          <b>Last player standing wins.</b> Each strike adds a letter. Spell{" "}
          {rules.strikeWord} and you become a ghost.
        </li>
      </ol>
      <button className="push primary" onClick={close}>Got it</button>
    </Popup>
  );
}
