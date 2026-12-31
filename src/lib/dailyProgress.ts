import { DAILY_GOAL, DAILY_STRIKES, type DailyMove, type DailyPuzzle } from "@shared/daily";

export const SAVE_KEY = "ghosted_daily_v1";

export function readProgress(puzzle: DailyPuzzle): DailyMove[] {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null");
    if (
      saved?.date === puzzle.date &&
      saved.seed === puzzle.seed &&
      Array.isArray(saved.moves) &&
      saved.moves.length < DAILY_GOAL + DAILY_STRIKES.length &&
      saved.moves.every(
        (m: DailyMove) =>
          (m.side === "left" || m.side === "right") &&
          typeof m.letter === "string" &&
          /^[a-z]$/.test(m.letter),
      )
    ) {
      return saved.moves;
    }
  } catch {
    // Storage may be disabled or contain an invalid save.
  }
  return [];
}

export function dailyMenuLabel(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null");
    if (saved?.date === new Date().toISOString().slice(0, 10)) {
      return saved.done ? "View score" : "Resume";
    }
  } catch {
    // The puzzle still works without persistent storage.
  }
  return `${DAILY_GOAL} safe moves`;
}
