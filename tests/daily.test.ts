import { describe, expect, it } from "vitest";
import {
  dailyPaths,
  dailyShare,
  makeDailyPuzzle,
  playDaily,
  type DailyMove,
} from "../shared/daily";
import { getDictionary } from "../shared/dictionary";

const date = "2026-12-31";
const board = dailyPaths({
  date,
  seed: "ran",
  words: ["rant", "branded", "transport", "ransom", "ransomware"],
});
const left = (letter: string): DailyMove => ({ side: "left", letter });
const right = (letter: string): DailyMove => ({ side: "right", letter });
const solution = [left("t"), ...[..."spor"].map(right)];

describe("Daily puzzle", () => {
  it("offers multiple winning openings at both ends every day of the rotation", () => {
    const dict = getDictionary();
    const seen = new Set<string>();
    for (let day = 0; day < 347; day++) {
      const today = new Date(Date.UTC(2026, 11, 31 + day)).toISOString().slice(0, 10);
      const puzzle = makeDailyPuzzle(today, dict);
      const { seed, paths } = dailyPaths(puzzle);
      expect(seed).toMatch(/^[a-z]{3}$/);
      const first = [...paths.keys()].filter(
        (f) => f.length === 4 && dict.isCommonWord(paths.get(f)!),
      );
      expect(first.filter((f) => f.startsWith(seed)).length).toBeGreaterThanOrEqual(2);
      expect(first.filter((f) => f.endsWith(seed)).length).toBeGreaterThanOrEqual(2);
      seen.add(seed);
    }
    expect(seen.size).toBe(347);
    expect(makeDailyPuzzle(date, dict).seed).toBe([...seen][0]);
  });

  it("keeps the previous fragment on a word or an impossible continuation", () => {
    const game = playDaily(board, [right("t"), left("b"), left("t")]);
    expect(game.turns.map((t) => t.outcome)).toEqual(["word", "blocked", "safe"]);
    expect(game.fragment).toBe("tran");
    expect(game.strikes).toBe(2);
    expect(game.done).toBe(false);
  });

  it("rejects a branch that can only reach eight letters by completing a word first", () => {
    const blocked = dailyPaths({ date, seed: "ran", words: ["ransom", "ransomware"] });
    expect(blocked.paths.has("rans")).toBe(false);
  });

  it("stops after five safe moves and shares a spoiler-free result", () => {
    const game = playDaily(board, [right("t"), ...solution, right("t")]);
    expect(game.fragment).toBe("transpor");
    expect(game.won).toBe(true);
    expect(game.done).toBe(true);
    expect(dailyShare(date, game)).toBe("GHOSTED Daily · 2026-12-31\n🟥🟩🟩🟩🟩🟩 5/5\n1 strike");
  });

  it("ends the run on the third strike even when replaying saved moves", () => {
    const game = playDaily(board, [left("q"), left("z"), right("t"), ...solution]);
    expect(game.done).toBe(true);
    expect(game.won).toBe(false);
    expect(game.score).toBe(0);
    expect(game.turns).toHaveLength(3);
  });
});
