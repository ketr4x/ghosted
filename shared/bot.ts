import type { DictionaryEngine, MoveOptionAnalysis } from "./dictionary";
import type { BotPersonality, Side } from "./protocol";

export interface BotPersona {
  name: string;
  personality: BotPersonality;
  tagline: string;
}

export const BOT_ROSTER: readonly BotPersona[] = [
  { name: "VEX", personality: "bluffer", tagline: "Bold Bluffer" },
  { name: "NYX", personality: "shark", tagline: "Lexicon Shark" },
  { name: "KAI", personality: "chaos", tagline: "Chaos Gremlin" },
  { name: "SOL", personality: "tactician", tagline: "Steady Tactician" },
  { name: "ECHO", personality: "bluffer", tagline: "Mind Games" },
  { name: "MIRA", personality: "tactician", tagline: "Quiet Trap" },
  { name: "ZED", personality: "shark", tagline: "Endgame Viper" },
  { name: "NOVA", personality: "chaos", tagline: "Wildcard" },
] as const;

export interface BotTellStep {
  delayMs: number;
  side: Side;
  letter: string | null;
}

export type BotTurnPlan =
  | {
      action: "challenge";
      tells: BotTellStep[];
      executeDelayMs: number;
    }
  | {
      action: "play";
      side: Side;
      letter: string;
      tells: BotTellStep[];
      executeDelayMs: number;
      isBluff: boolean;
    };

export interface BotDefenseStep {
  delayMs: number;
  typedText: string;
}

export interface BotDefenseRejection {
  delayMs: number;
  word: string;
}

export interface BotDefensePlan {
  hasWord: boolean;
  steps: BotDefenseStep[];
  submitWord?: string;
  submitAtMs?: number;
  rejectedAttempts?: BotDefenseRejection[];
  foldAtMs?: number;
}

const CHALLENGE_BLUFF_PROB: Record<BotPersonality, number> = {
  shark: 0.92,
  tactician: 0.85,
  bluffer: 0.78,
  chaos: 0.72,
};

const BOLD_CHALLENGE_PROB: Record<BotPersonality, number> = {
  chaos: 0.22,
  bluffer: 0.16,
  tactician: 0.08,
  shark: 0.04,
};

const INTENTIONAL_BLUFF_PROB: Record<BotPersonality, number> = {
  chaos: 0.28,
  bluffer: 0.24,
  tactician: 0.08,
  shark: 0.05,
};

const WEIGHTED_OPENERS: ReadonlyArray<{ letter: string; weight: number }> = [
  { letter: "r", weight: 10 },
  { letter: "s", weight: 10 },
  { letter: "t", weight: 10 },
  { letter: "n", weight: 9 },
  { letter: "c", weight: 9 },
  { letter: "p", weight: 8 },
  { letter: "m", weight: 8 },
  { letter: "a", weight: 8 },
  { letter: "e", weight: 8 },
  { letter: "l", weight: 7 },
  { letter: "d", weight: 7 },
  { letter: "g", weight: 6 },
  { letter: "b", weight: 6 },
  { letter: "h", weight: 6 },
  { letter: "f", weight: 5 },
  { letter: "o", weight: 4 },
  { letter: "i", weight: 4 },
  { letter: "w", weight: 4 },
  { letter: "v", weight: 3 },
  { letter: "k", weight: 2 },
];

const INTIMIDATING_BLUFF_LETTERS = new Set(["q", "x", "z", "j", "v", "k"]);
const PLAUSIBLE_BLUFF_LETTERS = new Set(["r", "s", "t", "n", "e", "a", "i", "o", "l", "d", "c", "p"]);
const DECOY_LETTERS = "rstnlcdpmagbhfeio";

const FAKE_SUFFIXES = ["ing", "tion", "ed", "er", "al", "ous", "ize", "ate", "ment", "ity", "est"];
const FAKE_PREFIXES = ["un", "re", "de", "pre", "sub", "ex", "con", "pro"];

export function pickBotPersona(
  existingNames: Iterable<string>,
  preferredPersonality?: BotPersonality,
  rng: () => number = Math.random
): BotPersona {
  const taken = new Set(Array.from(existingNames, (n) => n.toUpperCase()));

  const pool = preferredPersonality
    ? BOT_ROSTER.filter((p) => p.personality === preferredPersonality)
    : BOT_ROSTER;
  const unused = pool.filter((p) => !taken.has(p.name.toUpperCase()));
  if (unused.length > 0) {
    return unused[Math.floor(rng() * unused.length)];
  }

  // Keep the selected play style even when its usual names are taken.
  const base = pool[Math.floor(rng() * pool.length)] ?? BOT_ROSTER[0];
  let suffix = 2;
  while (taken.has(`${base.name}${suffix}`.toUpperCase())) {
    suffix++;
  }
  return {
    name: `${base.name}${suffix}`,
    personality: base.personality,
    tagline: base.tagline,
  };
}

function pickWeighted<T>(items: ReadonlyArray<{ item: T; weight: number }>, rng: () => number): T {
  let total = 0;
  for (const entry of items) {
    total += Math.max(0.01, entry.weight);
  }
  let roll = rng() * total;
  for (const entry of items) {
    roll -= Math.max(0.01, entry.weight);
    if (roll <= 0) return entry.item;
  }
  return items[items.length - 1].item;
}

function pickOpenerLetter(personality: BotPersonality, rng: () => number): string {
  const weighted = WEIGHTED_OPENERS.map(({ letter, weight }) => ({
    item: letter,
    weight: personality === "chaos" ? Math.max(3, weight * 0.7 + 3) : weight,
  }));
  return pickWeighted(weighted, rng);
}

function pickSafeMove(
  safeMoves: MoveOptionAnalysis[],
  personality: BotPersonality,
  rng: () => number
): MoveOptionAnalysis {
  const commonSafe = safeMoves.filter((m) => m.commonContinuations >= 2);
  const pool =
    commonSafe.length > 0 && (personality !== "chaos" || rng() < 0.65)
      ? commonSafe
      : safeMoves;

  if (personality === "shark" || personality === "tactician") {
    // Favor tighter traps: fewer total continuations without completing a word,
    // while still keeping at least 1-2 common words alive so the bot can defend if challenged.
    const scored = pool.map((m) => {
      const target = personality === "shark" ? 8 : 16;
      const distance = Math.abs(m.totalContinuations - target);
      const commonBonus = m.commonContinuations >= 2 ? 2.5 : m.commonContinuations === 1 ? 1.5 : 0.7;
      const weight = (1 / (1 + distance * 0.12)) * commonBonus;
      return { item: m, weight };
    });
    scored.sort((a, b) => b.weight - a.weight);
    const topSlice = scored.slice(0, Math.min(6, scored.length));
    return pickWeighted(topSlice, rng);
  }

  if (personality === "bluffer") {
    // Mix tricky rare-ish continuations with smooth plays
    const scored = pool.map((m) => ({
      item: m,
      weight: m.totalContinuations <= 25 ? 2.2 : 1.0,
    }));
    return pickWeighted(scored, rng);
  }

  // Chaos: unpredictable selection across valid continuations
  return pool[Math.floor(rng() * pool.length)];
}

function pickBluffMove(
  bluffMoves: MoveOptionAnalysis[],
  personality: BotPersonality,
  rng: () => number
): MoveOptionAnalysis {
  const weighted = bluffMoves.map((m) => {
    let weight = 1;
    if (INTIMIDATING_BLUFF_LETTERS.has(m.letter)) {
      weight = personality === "chaos" || personality === "bluffer" ? 4.5 : 2.5;
    } else if (PLAUSIBLE_BLUFF_LETTERS.has(m.letter)) {
      weight = personality === "tactician" || personality === "shark" ? 4.0 : 2.8;
    }
    return { item: m, weight };
  });
  return pickWeighted(weighted, rng);
}

function buildCursorTells(
  chosenSide: Side,
  chosenLetter: string,
  fragmentLength: number,
  executeDelayMs: number,
  rng: () => number
): BotTellStep[] {
  const tellCount = executeDelayMs >= 1700 ? (rng() < 0.55 ? 3 : 2) : rng() < 0.65 ? 2 : 1;
  const tells: BotTellStep[] = [];
  const otherSide: Side = chosenSide === "left" ? "right" : "left";

  const pickDecoyLetter = () => {
    const idx = Math.floor(rng() * DECOY_LETTERS.length);
    const ch = DECOY_LETTERS[idx];
    return ch === chosenLetter ? DECOY_LETTERS[(idx + 3) % DECOY_LETTERS.length] : ch;
  };

  if (tellCount === 1) {
    tells.push({
      delayMs: Math.round(executeDelayMs * (0.45 + rng() * 0.2)),
      side: chosenSide,
      letter: rng() < 0.65 ? chosenLetter : null,
    });
    return tells;
  }

  if (tellCount === 2) {
    const firstSide = fragmentLength === 0 ? "right" : rng() < 0.55 ? otherSide : chosenSide;
    tells.push({
      delayMs: Math.round(executeDelayMs * (0.28 + rng() * 0.14)),
      side: firstSide,
      letter: rng() < 0.5 ? pickDecoyLetter() : null,
    });
    tells.push({
      delayMs: Math.round(executeDelayMs * (0.64 + rng() * 0.14)),
      side: chosenSide,
      letter: rng() < 0.75 ? chosenLetter : null,
    });
    return tells;
  }

  // 3 tells: inspect opposite side -> test decoy -> settle on chosen side
  tells.push({
    delayMs: Math.round(executeDelayMs * (0.2 + rng() * 0.1)),
    side: fragmentLength === 0 ? "right" : otherSide,
    letter: null,
  });
  tells.push({
    delayMs: Math.round(executeDelayMs * (0.46 + rng() * 0.12)),
    side: fragmentLength === 0 ? "right" : rng() < 0.5 ? otherSide : chosenSide,
    letter: pickDecoyLetter(),
  });
  tells.push({
    delayMs: Math.round(executeDelayMs * (0.74 + rng() * 0.1)),
    side: chosenSide,
    letter: rng() < 0.8 ? chosenLetter : null,
  });
  return tells;
}

export function planBotTurn(
  dict: DictionaryEngine,
  fragment: string,
  minWordLength: number,
  personality: BotPersonality,
  canChallenge: boolean,
  turnSeconds = 6,
  rng: () => number = Math.random
): BotTurnPlan {
  const cleanFrag = fragment.toLowerCase().replace(/[^a-z]/g, "");
  const stats = dict.getFragmentStats(cleanFrag, minWordLength);

  // Keep execute timing within ~1.3s-2.6s while safely beating short turn clocks
  const maxSafeDelay = Math.max(1050, Math.min(2600, (turnSeconds - 1.0) * 1000));
  const minDelay = Math.min(1300, maxSafeDelay - 250);
  const executeDelayMs = Math.round(minDelay + rng() * Math.max(150, maxSafeDelay - minDelay));

  // 1. Evaluate challenge opportunity
  if (canChallenge && cleanFrag.length >= 1) {
    let challengeProb = 0;
    if (stats.count === 0) {
      challengeProb = CHALLENGE_BLUFF_PROB[personality];
    } else if (stats.count <= 3 && cleanFrag.length >= 4) {
      challengeProb = BOLD_CHALLENGE_PROB[personality];
    }

    if (challengeProb > 0 && rng() < challengeProb) {
      const challengeDelay = Math.round(
        Math.min(maxSafeDelay, 900 + rng() * Math.min(1100, Math.max(300, maxSafeDelay - 900)))
      );
      const tells: BotTellStep[] = [
        {
          delayMs: Math.round(challengeDelay * 0.42),
          side: rng() < 0.5 ? "left" : "right",
          letter: null,
        },
      ];
      return {
        action: "challenge",
        tells,
        executeDelayMs: challengeDelay,
      };
    }
  }

  // 2. Starting letter when fragment is empty
  if (cleanFrag.length === 0) {
    const letter = pickOpenerLetter(personality, rng);
    const tells = buildCursorTells("right", letter, 0, executeDelayMs, rng);
    return {
      action: "play",
      side: "right",
      letter,
      tells,
      executeDelayMs,
      isBluff: false,
    };
  }

  // 3. Analyze all 52 candidate extensions
  const moves = dict.analyzeNextMoves(cleanFrag, minWordLength);
  const safeMoves = moves.filter((m) => !m.completesWord && m.totalContinuations > 0);
  const bluffMoves = moves.filter((m) => !m.completesWord && m.totalContinuations === 0);
  const completingMoves = moves.filter((m) => m.completesWord);

  let chosen: MoveOptionAnalysis;
  let isBluff = false;

  const wantsIntentionalBluff =
    cleanFrag.length >= 2 &&
    bluffMoves.length > 0 &&
    rng() < INTENTIONAL_BLUFF_PROB[personality];

  if (safeMoves.length > 0 && !wantsIntentionalBluff) {
    chosen = pickSafeMove(safeMoves, personality, rng);
  } else if (bluffMoves.length > 0) {
    chosen = pickBluffMove(bluffMoves, personality, rng);
    isBluff = true;
  } else if (safeMoves.length > 0) {
    chosen = pickSafeMove(safeMoves, personality, rng);
  } else if (completingMoves.length > 0) {
    // Only complete a word when literally every move completes a word
    chosen = completingMoves[Math.floor(rng() * completingMoves.length)];
  } else {
    chosen = moves[Math.floor(rng() * moves.length)];
  }

  const tells = buildCursorTells(chosen.side, chosen.letter, cleanFrag.length, executeDelayMs, rng);
  return {
    action: "play",
    side: chosen.side,
    letter: chosen.letter,
    tells,
    executeDelayMs,
    isBluff,
  };
}

function buildFakeWord(fragment: string, rng: () => number): string {
  const usePrefix = rng() < 0.35;
  const suffix = FAKE_SUFFIXES[Math.floor(rng() * FAKE_SUFFIXES.length)];
  const prefix = usePrefix ? FAKE_PREFIXES[Math.floor(rng() * FAKE_PREFIXES.length)] : "";
  return (prefix + fragment + suffix).slice(0, 14);
}

export function planBotChallengeDefense(
  dict: DictionaryEngine,
  fragment: string,
  minWordLength: number,
  challengeSeconds: number,
  rng: () => number = Math.random
): BotDefensePlan {
  const cleanFrag = fragment.toLowerCase().replace(/[^a-z]/g, "");
  const defenseWord = dict.findDefenseWord(cleanFrag, minWordLength);
  const maxSubmitMs = Math.max(2200, (challengeSeconds - 1.5) * 1000);

  if (defenseWord) {
    const steps: BotDefenseStep[] = [];
    const startMs = Math.round(520 + rng() * 380);
    const includeTypo = defenseWord.length >= 5 && maxSubmitMs >= 3600 && rng() < 0.35;
    const typoAt = includeTypo ? Math.max(2, Math.floor(defenseWord.length * 0.55)) : -1;

    // Build keystroke sequence
    const typedSequence: string[] = [];
    for (let i = 1; i <= defenseWord.length; i++) {
      const partial = defenseWord.slice(0, i);
      if (i === typoAt) {
        const wrongChar = defenseWord[i - 1] === "e" ? "r" : "e";
        typedSequence.push(defenseWord.slice(0, i - 1) + wrongChar);
        typedSequence.push(defenseWord.slice(0, i - 1));
      }
      typedSequence.push(partial);
    }

    const typingWindow = Math.max(900, maxSubmitMs - startMs - 420);
    const perKey = Math.min(260, Math.max(95, Math.floor(typingWindow / Math.max(1, typedSequence.length))));

    let cursorMs = startMs;
    for (const text of typedSequence) {
      steps.push({ delayMs: cursorMs, typedText: text });
      cursorMs += Math.round(perKey * (0.75 + rng() * 0.5));
    }

    const submitAtMs = Math.min(maxSubmitMs, cursorMs + Math.round(220 + rng() * 220));
    return {
      hasWord: true,
      steps,
      submitWord: defenseWord,
      submitAtMs,
    };
  }

  // Caught bluffing! Panicked fake typing, backspace, optional rejected submit, then fold or timeout.
  const steps: BotDefenseStep[] = [];
  const rejectedAttempts: BotDefenseRejection[] = [];
  const totalBudgetMs = Math.max(3000, (challengeSeconds - 0.6) * 1000);

  const fake1 = buildFakeWord(cleanFrag, rng);
  let cursorMs = Math.round(650 + rng() * 450);

  // Type first fake word
  for (let i = 1; i <= fake1.length && cursorMs < totalBudgetMs * 0.52; i++) {
    steps.push({ delayMs: cursorMs, typedText: fake1.slice(0, i) });
    cursorMs += Math.round(135 + rng() * 115);
  }

  // 70% chance to desperately submit the fake word and get buzzer-rejected
  if (rng() < 0.7 && cursorMs < totalBudgetMs * 0.58) {
    cursorMs += 180;
    const submittedText = steps[steps.length - 1]?.typedText ?? fake1;
    rejectedAttempts.push({ delayMs: cursorMs, word: submittedText });
    cursorMs += Math.round(380 + rng() * 250);
  }

  // Panic backspace partway
  let current = steps[steps.length - 1]?.typedText ?? fake1;
  const backspaceCount = Math.min(current.length, Math.max(2, Math.floor(current.length * 0.6)));
  for (let b = 0; b < backspaceCount && cursorMs < totalBudgetMs * 0.75; b++) {
    current = current.slice(0, -1);
    steps.push({ delayMs: cursorMs, typedText: current });
    cursorMs += Math.round(80 + rng() * 60);
  }

  // Start typing a second desperate fake word
  const fake2 = buildFakeWord(cleanFrag, rng);
  for (let i = Math.min(current.length + 1, fake2.length); i <= fake2.length && cursorMs < totalBudgetMs * 0.9; i++) {
    steps.push({ delayMs: cursorMs, typedText: fake2.slice(0, i) });
    cursorMs += Math.round(140 + rng() * 120);
  }

  // 55% chance to fold near the end; otherwise let the clock run out in panic
  const shouldFold = rng() < 0.55;
  const foldAtMs = shouldFold
    ? Math.round(Math.min(totalBudgetMs - 300, Math.max(cursorMs + 250, (challengeSeconds - 1.3) * 1000)))
    : undefined;

  return {
    hasWord: false,
    steps,
    rejectedAttempts: rejectedAttempts.length > 0 ? rejectedAttempts : undefined,
    foldAtMs,
  };
}
