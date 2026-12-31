import type { DailyMove } from "./daily";
import { sanitizePlayerName, type StrikeWordOption } from "./protocol";

export interface AuthUser {
  id: string;
  name: string;
  nickname: string;
  email?: string;
  picture?: string;
}

export interface MultiplayerStats {
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  currentWinStreak: number;
  bestWinStreak: number;
  roundsPlayed: number;
  lettersPlayed: number;
  challengesWon: number;
  challengesLost: number;
  bluffsSurvived: number;
  wordsCompleted: number;
  strikesTaken: number;
  ghostedCount: number;
  soloMatchesPlayed: number;
  soloMatchesWon: number;
}

export interface MatchHistoryEntry {
  matchId: string;
  roomCode: string;
  playedAt: number;
  won: boolean;
  placement: number;
  playerCount: number;
  humanCount: number;
  botCount: number;
  rounds: number;
  strikes: number;
  maxStrikes: number;
  strikeWord: StrikeWordOption;
  lettersPlayed: number;
  challengesWon: number;
  challengesLost: number;
  bluffsSurvived: number;
  wordsCompleted: number;
  winnerName: string;
}

export interface DailyPuzzleRecord {
  date: string;
  seed: string;
  won: boolean;
  score: number;
  strikes: number;
  moves: DailyMove[];
  completedAt: number;
}

export interface DailyStats {
  played: number;
  won: number;
  perfectRuns: number;
  currentStreak: number;
  bestStreak: number;
  totalSafeMoves: number;
  totalStrikes: number;
  recentDays: DailyPuzzleRecord[];
}

export interface UserProfile {
  user: AuthUser;
  createdAt: number;
  updatedAt: number;
  multiplayer: MultiplayerStats;
  daily: DailyStats;
  recentMatches: MatchHistoryEntry[];
}

export interface AuthMeResponse {
  configured: boolean;
  user: AuthUser | null;
  profile: UserProfile | null;
}

export const MAX_RECENT_MATCHES = 25;
export const MAX_RECENT_DAILY_DAYS = 30;

export function createEmptyMultiplayerStats(): MultiplayerStats {
  return {
    matchesPlayed: 0,
    matchesWon: 0,
    matchesLost: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
    roundsPlayed: 0,
    lettersPlayed: 0,
    challengesWon: 0,
    challengesLost: 0,
    bluffsSurvived: 0,
    wordsCompleted: 0,
    strikesTaken: 0,
    ghostedCount: 0,
    soloMatchesPlayed: 0,
    soloMatchesWon: 0,
  };
}

export function createEmptyDailyStats(): DailyStats {
  return {
    played: 0,
    won: 0,
    perfectRuns: 0,
    currentStreak: 0,
    bestStreak: 0,
    totalSafeMoves: 0,
    totalStrikes: 0,
    recentDays: [],
  };
}

export function deriveDefaultNickname(givenName?: string, fullName?: string): string {
  const candidate = (givenName && givenName.trim()) || (fullName && fullName.trim().split(/\s+/)[0]) || "";
  return sanitizePlayerName(candidate);
}

export function createEmptyProfile(user: AuthUser, now: number = Date.now()): UserProfile {
  return {
    user: {
      ...user,
      nickname: sanitizePlayerName(user.nickname || user.name),
    },
    createdAt: now,
    updatedAt: now,
    multiplayer: createEmptyMultiplayerStats(),
    daily: createEmptyDailyStats(),
    recentMatches: [],
  };
}

const UTC_DAY_MS = 86_400_000;

export function isValidUtcDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === value;
}

export function utcDateToday(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function utcDayIndex(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00.000Z`) / UTC_DAY_MS);
}

export function computeDailyStreaks(
  wonDates: string[],
  referenceDate: string = utcDateToday(),
): { currentStreak: number; bestStreak: number } {
  const uniqueDays = Array.from(
    new Set(wonDates.filter(isValidUtcDateString).map(utcDayIndex)),
  ).sort((a, b) => a - b);

  if (uniqueDays.length === 0) {
    return { currentStreak: 0, bestStreak: 0 };
  }

  let bestStreak = 1;
  let run = 1;
  for (let i = 1; i < uniqueDays.length; i++) {
    if (uniqueDays[i] === uniqueDays[i - 1] + 1) {
      run++;
      if (run > bestStreak) bestStreak = run;
    } else {
      run = 1;
    }
  }

  const refDay = utcDayIndex(referenceDate);
  const lastWonDay = uniqueDays[uniqueDays.length - 1];

  // Current streak stays alive if the player won today or yesterday UTC.
  if (lastWonDay < refDay - 1) {
    return { currentStreak: 0, bestStreak };
  }

  let currentStreak = 1;
  for (let i = uniqueDays.length - 2; i >= 0; i--) {
    if (uniqueDays[i] === uniqueDays[i + 1] - 1) {
      currentStreak++;
    } else {
      break;
    }
  }

  return { currentStreak, bestStreak };
}

export function applyMatchResult(
  profile: UserProfile,
  entry: MatchHistoryEntry,
  recordedMatchIds: Set<string>,
  now: number = Date.now(),
): { profile: UserProfile; recorded: boolean } {
  if (!entry.matchId || recordedMatchIds.has(entry.matchId)) {
    return { profile, recorded: false };
  }

  const isSolo = entry.humanCount <= 1 && entry.botCount >= 1;
  const becameGhost = entry.strikes >= entry.maxStrikes;
  const mp = profile.multiplayer;

  const nextWinStreak = entry.won ? mp.currentWinStreak + 1 : 0;
  const nextMultiplayer: MultiplayerStats = {
    matchesPlayed: mp.matchesPlayed + 1,
    matchesWon: mp.matchesWon + (entry.won ? 1 : 0),
    matchesLost: mp.matchesLost + (entry.won ? 0 : 1),
    currentWinStreak: nextWinStreak,
    bestWinStreak: Math.max(mp.bestWinStreak, nextWinStreak),
    roundsPlayed: mp.roundsPlayed + Math.max(0, entry.rounds),
    lettersPlayed: mp.lettersPlayed + Math.max(0, entry.lettersPlayed),
    challengesWon: mp.challengesWon + Math.max(0, entry.challengesWon),
    challengesLost: mp.challengesLost + Math.max(0, entry.challengesLost),
    bluffsSurvived: mp.bluffsSurvived + Math.max(0, entry.bluffsSurvived),
    wordsCompleted: mp.wordsCompleted + Math.max(0, entry.wordsCompleted),
    strikesTaken: mp.strikesTaken + Math.max(0, entry.strikes),
    ghostedCount: mp.ghostedCount + (becameGhost ? 1 : 0),
    soloMatchesPlayed: mp.soloMatchesPlayed + (isSolo ? 1 : 0),
    soloMatchesWon: mp.soloMatchesWon + (isSolo && entry.won ? 1 : 0),
  };

  const recentMatches = [entry, ...profile.recentMatches.filter((m) => m.matchId !== entry.matchId)]
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, MAX_RECENT_MATCHES);

  return {
    recorded: true,
    profile: {
      ...profile,
      updatedAt: now,
      multiplayer: nextMultiplayer,
      recentMatches,
    },
  };
}

export function applyDailyResult(
  profile: UserProfile,
  record: DailyPuzzleRecord,
  allWonDates: Set<string>,
  recordedDailyDates: Set<string>,
  now: number = Date.now(),
): { profile: UserProfile; recorded: boolean } {
  if (!isValidUtcDateString(record.date) || recordedDailyDates.has(record.date)) {
    return { profile, recorded: false };
  }

  const nextWonDates = new Set(allWonDates);
  if (record.won) {
    nextWonDates.add(record.date);
  }

  const { currentStreak, bestStreak } = computeDailyStreaks(
    Array.from(nextWonDates),
    utcDateToday(now),
  );

  const d = profile.daily;
  const recentDays = [record, ...d.recentDays.filter((item) => item.date !== record.date)]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, MAX_RECENT_DAILY_DAYS);

  const nextDaily: DailyStats = {
    played: d.played + 1,
    won: d.won + (record.won ? 1 : 0),
    perfectRuns: d.perfectRuns + (record.won && record.strikes === 0 ? 1 : 0),
    currentStreak,
    bestStreak: Math.max(d.bestStreak, bestStreak),
    totalSafeMoves: d.totalSafeMoves + Math.max(0, record.score),
    totalStrikes: d.totalStrikes + Math.max(0, record.strikes),
    recentDays,
  };

  return {
    recorded: true,
    profile: {
      ...profile,
      updatedAt: now,
      daily: nextDaily,
    },
  };
}

export interface PlayerBadge {
  title: string;
  subtitle: string;
  accent: string;
}

export function computePlayerBadge(profile: UserProfile): PlayerBadge {
  const { multiplayer: mp, daily } = profile;
  const totalGames = mp.matchesPlayed + daily.played;
  if (totalGames === 0) {
    return {
      title: "Fresh Spirit",
      subtitle: "Play a match or daily puzzle to earn your first title",
      accent: "#b9b1d7",
    };
  }

  const totalChallenges = mp.challengesWon + mp.challengesLost;
  const challengeRate = totalChallenges > 0 ? mp.challengesWon / totalChallenges : 0;
  const winRate = mp.matchesPlayed > 0 ? mp.matchesWon / mp.matchesPlayed : 0;

  if (mp.bestWinStreak >= 5 || (mp.matchesPlayed >= 8 && winRate >= 0.7)) {
    return {
      title: "Spectral Legend",
      subtitle: `${Math.round(winRate * 100)}% win rate across ${mp.matchesPlayed} matches`,
      accent: "#ffd27d",
    };
  }
  if (mp.bluffsSurvived >= 5 && mp.bluffsSurvived >= mp.challengesWon) {
    return {
      title: "Master Bluffer",
      subtitle: `${mp.bluffsSurvived} dead-end bluffs slipped past opponents`,
      accent: "#c5a5ff",
    };
  }
  if (totalChallenges >= 5 && challengeRate >= 0.65) {
    return {
      title: "Bluff Hunter",
      subtitle: `${Math.round(challengeRate * 100)}% challenge accuracy`,
      accent: "#68ffdb",
    };
  }
  if (daily.bestStreak >= 3 || daily.perfectRuns >= 2) {
    return {
      title: "Daily Phantom",
      subtitle: `${daily.won} daily puzzle${daily.won === 1 ? "" : "s"} solved`,
      accent: "#ffd27d",
    };
  }
  if (mp.wordsCompleted >= 6) {
    return {
      title: "Word Magnet",
      subtitle: `${mp.wordsCompleted} trap words completed`,
      accent: "#ff83ac",
    };
  }
  return {
    title: "Night Haunter",
    subtitle: `${mp.lettersPlayed + daily.totalSafeMoves} letters played`,
    accent: "#68ffdb",
  };
}
