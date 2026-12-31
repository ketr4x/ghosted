import { describe, expect, it } from "vitest";
import {
  applyDailyResult,
  applyMatchResult,
  computeDailyStreaks,
  computePlayerBadge,
  createEmptyProfile,
  deriveDefaultNickname,
  type DailyPuzzleRecord,
  type MatchHistoryEntry,
} from "../shared/profile";

function makeMatch(overrides: Partial<MatchHistoryEntry> = {}): MatchHistoryEntry {
  return {
    matchId: "match-1",
    roomCode: "ABCDE",
    playedAt: 1_700_000_000_000,
    won: true,
    placement: 1,
    playerCount: 4,
    humanCount: 4,
    botCount: 0,
    rounds: 5,
    strikes: 1,
    maxStrikes: 3,
    strikeWord: "GHO",
    lettersPlayed: 14,
    challengesWon: 2,
    challengesLost: 1,
    bluffsSurvived: 1,
    wordsCompleted: 1,
    winnerName: "Ada",
    ...overrides,
  };
}

function makeDaily(overrides: Partial<DailyPuzzleRecord> = {}): DailyPuzzleRecord {
  return {
    date: "2026-12-30",
    seed: "ran",
    won: true,
    score: 5,
    strikes: 0,
    moves: [{ side: "left", letter: "t" }],
    completedAt: Date.parse("2026-12-30T12:00:00Z"),
    ...overrides,
  };
}

describe("User profile & stats calculations", () => {
  it("derives sanitized default nicknames", () => {
    expect(deriveDefaultNickname("  Ada ", "Ada Lovelace")).toBe("Ada");
    expect(deriveDefaultNickname(undefined, "Spectral Sam Smith")).toBe("Spectral");
    expect(deriveDefaultNickname("", "")).toBe("GhostPlayer");
  });

  it("records multiplayer matches, streaks, and deduplicates by matchId", () => {
    let profile = createEmptyProfile({
      id: "google:123",
      name: "Ada Lovelace",
      nickname: "Ada",
    });
    const recordedIds = new Set<string>();

    const first = applyMatchResult(profile, makeMatch({ matchId: "m1", won: true }), recordedIds);
    expect(first.recorded).toBe(true);
    recordedIds.add("m1");
    profile = first.profile;

    // Duplicate matchId must be ignored
    const dup = applyMatchResult(profile, makeMatch({ matchId: "m1", won: true }), recordedIds);
    expect(dup.recorded).toBe(false);
    expect(dup.profile.multiplayer.matchesPlayed).toBe(1);

    // Second win extends streak, solo match vs bots tracked separately too
    const second = applyMatchResult(
      profile,
      makeMatch({
        matchId: "m2",
        won: true,
        humanCount: 1,
        botCount: 3,
        playedAt: 1_700_000_050_000,
      }),
      recordedIds,
    );
    recordedIds.add("m2");
    profile = second.profile;
    expect(profile.multiplayer.currentWinStreak).toBe(2);
    expect(profile.multiplayer.bestWinStreak).toBe(2);
    expect(profile.multiplayer.soloMatchesPlayed).toBe(1);
    expect(profile.multiplayer.soloMatchesWon).toBe(1);

    // Loss resets currentWinStreak, preserves bestWinStreak, and counts ghosting
    const third = applyMatchResult(
      profile,
      makeMatch({
        matchId: "m3",
        won: false,
        placement: 3,
        strikes: 3,
        maxStrikes: 3,
        playedAt: 1_700_000_100_000,
      }),
      recordedIds,
    );
    profile = third.profile;
    expect(profile.multiplayer.matchesPlayed).toBe(3);
    expect(profile.multiplayer.matchesWon).toBe(2);
    expect(profile.multiplayer.matchesLost).toBe(1);
    expect(profile.multiplayer.currentWinStreak).toBe(0);
    expect(profile.multiplayer.bestWinStreak).toBe(2);
    expect(profile.multiplayer.ghostedCount).toBe(1);
    expect(profile.recentMatches.map((m) => m.matchId)).toEqual(["m3", "m2", "m1"]);
  });

  it("computes UTC daily streaks accurately across consecutive days and gaps", () => {
    // Active streak ending today
    expect(
      computeDailyStreaks(["2026-12-28", "2026-12-29", "2026-12-30"], "2026-12-30"),
    ).toEqual({ currentStreak: 3, bestStreak: 3 });

    // Streak still alive if last win was yesterday UTC
    expect(
      computeDailyStreaks(["2026-12-28", "2026-12-29"], "2026-12-30"),
    ).toEqual({ currentStreak: 2, bestStreak: 2 });

    // Broken streak if two days have passed without a win
    expect(
      computeDailyStreaks(["2026-12-26", "2026-12-27", "2026-12-28"], "2026-12-30"),
    ).toEqual({ currentStreak: 0, bestStreak: 3 });

    // Earlier best streak preserved alongside newer shorter current streak
    expect(
      computeDailyStreaks(
        ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-29", "2026-12-30"],
        "2026-12-30",
      ),
    ).toEqual({ currentStreak: 2, bestStreak: 4 });
  });

  it("records daily results idempotently and tracks perfect runs", () => {
    let profile = createEmptyProfile({
      id: "google:456",
      name: "Grace",
      nickname: "Grace",
    });
    const wonDates = new Set<string>();
    const recordedDates = new Set<string>();
    const now = Date.parse("2026-12-31T08:00:00Z");

    const day1 = applyDailyResult(
      profile,
      makeDaily({ date: "2026-12-30", won: true, strikes: 0 }),
      wonDates,
      recordedDates,
      now,
    );
    expect(day1.recorded).toBe(true);
    recordedDates.add("2026-12-30");
    wonDates.add("2026-12-30");
    profile = day1.profile;

    // Duplicate date ignored
    const dup = applyDailyResult(
      profile,
      makeDaily({ date: "2026-12-30", won: false, strikes: 3 }),
      wonDates,
      recordedDates,
      now,
    );
    expect(dup.recorded).toBe(false);

    const day2 = applyDailyResult(
      profile,
      makeDaily({ date: "2026-12-31", won: true, strikes: 1 }),
      wonDates,
      recordedDates,
      now,
    );
    profile = day2.profile;
    expect(profile.daily.played).toBe(2);
    expect(profile.daily.won).toBe(2);
    expect(profile.daily.perfectRuns).toBe(1);
    expect(profile.daily.currentStreak).toBe(2);
    expect(profile.daily.bestStreak).toBe(2);
    expect(profile.daily.recentDays.map((d) => d.date)).toEqual(["2026-12-31", "2026-12-30"]);
  });

  it("computes playstyle badges for new and active players", () => {
    const fresh = createEmptyProfile({ id: "google:1", name: "New", nickname: "New" });
    expect(computePlayerBadge(fresh).title).toBe("Fresh Spirit");

    const bluffer = {
      ...fresh,
      multiplayer: {
        ...fresh.multiplayer,
        matchesPlayed: 4,
        bluffsSurvived: 6,
        challengesWon: 2,
      },
    };
    expect(computePlayerBadge(bluffer).title).toBe("Master Bluffer");
  });
});
