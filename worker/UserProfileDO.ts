import { DurableObject } from "cloudflare:workers";
import { sanitizePlayerName } from "../shared/protocol";
import {
  applyDailyResult,
  applyMatchResult,
  computeDailyStreaks,
  createEmptyProfile,
  utcDateToday,
  type AuthUser,
  type DailyPuzzleRecord,
  type MatchHistoryEntry,
  type UserProfile,
} from "../shared/profile";

export const INTERNAL_SESSION_IAT_HEADER = "X-Ghosted-Session-Iat";

const STORAGE_PROFILE_KEY = "profile";
const STORAGE_MATCH_IDS_KEY = "recordedMatchIds";
const STORAGE_DAILY_DATES_KEY = "recordedDailyDates";
const STORAGE_WON_DAILY_DATES_KEY = "wonDailyDates";
const STORAGE_REVOKED_BEFORE_KEY = "revokedBefore";
const MAX_TRACKED_MATCH_IDS = 500;

export class UserProfileDO extends DurableObject {
  private profile: UserProfile | null = null;
  private recordedMatchIds: string[] = [];
  private recordedDailyDates: string[] = [];
  private wonDailyDates: string[] = [];
  private revokedBefore = 0;
  private loaded = false;

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const [profile, matchIds, dailyDates, wonDates, revokedBefore] = await Promise.all([
      this.ctx.storage.get<UserProfile>(STORAGE_PROFILE_KEY),
      this.ctx.storage.get<string[]>(STORAGE_MATCH_IDS_KEY),
      this.ctx.storage.get<string[]>(STORAGE_DAILY_DATES_KEY),
      this.ctx.storage.get<string[]>(STORAGE_WON_DAILY_DATES_KEY),
      this.ctx.storage.get<number>(STORAGE_REVOKED_BEFORE_KEY),
    ]);

    this.profile = profile ?? null;
    this.recordedMatchIds = Array.isArray(matchIds) ? matchIds : [];
    this.recordedDailyDates = Array.isArray(dailyDates) ? dailyDates : [];
    this.wonDailyDates = Array.isArray(wonDates) ? wonDates : [];
    this.revokedBefore = typeof revokedBefore === "number" ? revokedBefore : 0;
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    if (!this.profile) return;
    await this.ctx.storage.put({
      [STORAGE_PROFILE_KEY]: this.profile,
      [STORAGE_MATCH_IDS_KEY]: this.recordedMatchIds,
      [STORAGE_DAILY_DATES_KEY]: this.recordedDailyDates,
      [STORAGE_WON_DAILY_DATES_KEY]: this.wonDailyDates,
      [STORAGE_REVOKED_BEFORE_KEY]: this.revokedBefore,
    });
  }

  private isSessionRevoked(request: Request): boolean {
    if (this.revokedBefore <= 0) return false;
    const raw = request.headers.get(INTERNAL_SESSION_IAT_HEADER);
    if (!raw) return false;
    const iat = Number(raw);
    if (!Number.isFinite(iat)) return true;
    return iat < this.revokedBefore;
  }

  private withFreshDailyStreak(profile: UserProfile, now: number = Date.now()): UserProfile {
    const { currentStreak, bestStreak } = computeDailyStreaks(
      this.wonDailyDates,
      utcDateToday(now),
    );
    return {
      ...profile,
      daily: {
        ...profile.daily,
        currentStreak,
        bestStreak: Math.max(profile.daily.bestStreak, bestStreak),
      },
    };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    await this.ensureLoaded();

    if (request.method === "POST" && url.pathname === "/revoke-sessions") {
      this.revokedBefore = Math.max(this.revokedBefore, Date.now());
      if (this.profile) {
        await this.persist();
      } else {
        await this.ctx.storage.put(STORAGE_REVOKED_BEFORE_KEY, this.revokedBefore);
      }
      return Response.json(
        { ok: true },
        { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
      );
    }

    if (request.method === "GET" && url.pathname === "/profile") {
      if (!this.profile) {
        return Response.json(
          { error: "Profile not found" },
          { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      if (this.isSessionRevoked(request)) {
        return Response.json(
          { error: "Session revoked" },
          { status: 401, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      return Response.json(this.withFreshDailyStreak(this.profile), {
        headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
      });
    }

    if (request.method === "DELETE" && url.pathname === "/profile") {
      if (this.isSessionRevoked(request)) {
        return Response.json(
          { error: "Session revoked" },
          { status: 401, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      this.profile = null;
      this.recordedMatchIds = [];
      this.recordedDailyDates = [];
      this.wonDailyDates = [];
      this.revokedBefore = 0;
      await this.ctx.storage.deleteAll();
      return Response.json(
        { ok: true, deleted: true },
        { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
      );
    }

    if (request.method === "POST" && url.pathname === "/upsert-user") {
      const body = (await request.json().catch(() => null)) as { user?: AuthUser } | null;
      const incoming = body?.user;
      if (!incoming || typeof incoming.id !== "string" || !incoming.id) {
        return Response.json({ error: "Invalid user payload" }, { status: 400 });
      }

      const now = Date.now();
      if (!this.profile) {
        this.profile = createEmptyProfile(incoming, now);
      } else {
        this.profile = {
          ...this.profile,
          updatedAt: now,
          user: {
            id: this.profile.user.id,
            name: incoming.name || this.profile.user.name,
            nickname: this.profile.user.nickname || sanitizePlayerName(incoming.nickname || incoming.name),
            email: incoming.email ?? this.profile.user.email,
            picture: incoming.picture ?? this.profile.user.picture,
          },
        };
      }

      await this.persist();
      return Response.json(this.withFreshDailyStreak(this.profile, now));
    }

    if (request.method === "PATCH" && url.pathname === "/nickname") {
      if (!this.profile) {
        return Response.json(
          { error: "Profile not found" },
          { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      if (this.isSessionRevoked(request)) {
        return Response.json(
          { error: "Session revoked" },
          { status: 401, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      const body = (await request.json().catch(() => null)) as { nickname?: string } | null;
      if (typeof body?.nickname !== "string" || !body.nickname.trim()) {
        return Response.json(
          { error: "Nickname cannot be empty" },
          { status: 400, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      const now = Date.now();
      this.profile = {
        ...this.profile,
        updatedAt: now,
        user: {
          ...this.profile.user,
          nickname: sanitizePlayerName(body.nickname),
        },
      };
      await this.persist();
      return Response.json(this.withFreshDailyStreak(this.profile, now), {
        headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
      });
    }

    if (request.method === "POST" && url.pathname === "/record-match") {
      if (!this.profile) {
        return Response.json({ error: "Profile not found" }, { status: 404 });
      }
      const body = (await request.json().catch(() => null)) as { entry?: MatchHistoryEntry } | null;
      const entry = body?.entry;
      if (!entry || typeof entry.matchId !== "string" || !entry.matchId) {
        return Response.json({ error: "Invalid match entry" }, { status: 400 });
      }

      const now = Date.now();
      const recordedSet = new Set(this.recordedMatchIds);
      const { profile, recorded } = applyMatchResult(this.profile, entry, recordedSet, now);
      if (recorded) {
        this.profile = profile;
        this.recordedMatchIds = [...this.recordedMatchIds, entry.matchId].slice(
          -MAX_TRACKED_MATCH_IDS,
        );
        await this.persist();
      }
      return Response.json({
        ok: true,
        recorded,
        profile: this.withFreshDailyStreak(this.profile, now),
      });
    }

    if (request.method === "POST" && url.pathname === "/record-daily") {
      if (!this.profile) {
        return Response.json(
          { error: "Profile not found" },
          { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      if (this.isSessionRevoked(request)) {
        return Response.json(
          { error: "Session revoked" },
          { status: 401, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }
      const body = (await request.json().catch(() => null)) as { record?: DailyPuzzleRecord } | null;
      const record = body?.record;
      if (!record || typeof record.date !== "string") {
        return Response.json(
          { error: "Invalid daily record" },
          { status: 400, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
        );
      }

      const now = Date.now();
      const { profile, recorded } = applyDailyResult(
        this.profile,
        record,
        new Set(this.wonDailyDates),
        new Set(this.recordedDailyDates),
        now,
      );
      if (recorded) {
        this.profile = profile;
        this.recordedDailyDates = [...this.recordedDailyDates, record.date];
        if (record.won) {
          this.wonDailyDates = [...this.wonDailyDates, record.date];
        }
        await this.persist();
      }
      return Response.json(
        {
          ok: true,
          recorded,
          profile: this.withFreshDailyStreak(this.profile, now),
        },
        { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
      );
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  }
}
