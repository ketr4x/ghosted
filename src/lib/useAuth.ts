import { useCallback, useEffect, useRef, useState } from "react";
import type { DailyMove } from "@shared/daily";
import type { AuthMeResponse, AuthUser, UserProfile } from "@shared/profile";
import { SAVE_KEY } from "@src/lib/dailyProgress";

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  not_configured: "Google sign-in is not configured on this server.",
  google_denied: "Google sign-in was cancelled or denied.",
  invalid_state: "Sign-in session expired. Please try again.",
  token_exchange_failed: "Could not complete Google sign-in. Please try again.",
  userinfo_failed: "Could not load your Google account details. Please try again.",
  profile_error: "Could not load your Ghosted profile. Please try again.",
};

function consumeAuthErrorFromUrl(): string | null {
  try {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("auth_error");
    if (!code) return null;
    url.searchParams.delete("auth_error");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    return AUTH_ERROR_MESSAGES[code] ?? "Google sign-in failed. Please try again.";
  } catch {
    return null;
  }
}

export interface AuthStateApi {
  loading: boolean;
  configured: boolean;
  user: AuthUser | null;
  profile: UserProfile | null;
  authError: string | null;
  dismissAuthError: () => void;
  signIn: () => void;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<boolean>;
  refreshProfile: () => Promise<UserProfile | null>;
  updateNickname: (nickname: string) => Promise<UserProfile | null>;
  recordDailyResult: (date: string, moves: DailyMove[]) => Promise<UserProfile | null>;
}

export function useAuth(): AuthStateApi {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(() => consumeAuthErrorFromUrl());
  const syncedDailyDateRef = useRef<string | null>(null);

  const dismissAuthError = useCallback(() => setAuthError(null), []);

  const fetchMe = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as AuthMeResponse;
      setConfigured(Boolean(data.configured));
      setUser(data.user ?? null);
      setProfile(data.profile ?? null);
    } catch {
      // Auth is optional; never block guest play on fetch errors.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMe();
  }, [fetchMe]);

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    try {
      const res = await fetch("/api/profile", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (res.status === 401) {
        setUser(null);
        setProfile(null);
        return null;
      }
      if (!res.ok) return null;
      const next = (await res.json()) as UserProfile;
      setUser(next.user);
      setProfile(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  const recordDailyResult = useCallback(
    async (date: string, moves: DailyMove[]): Promise<UserProfile | null> => {
      try {
        const res = await fetch("/api/profile/daily", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ date, moves }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { profile?: UserProfile };
        if (data.profile) {
          setUser(data.profile.user);
          setProfile(data.profile);
          return data.profile;
        }
        return null;
      } catch {
        return null;
      }
    },
    [],
  );

  // If the user finished today's daily puzzle before signing in, sync it automatically.
  useEffect(() => {
    if (!user || !profile) return;
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as {
        date?: string;
        moves?: DailyMove[];
        done?: boolean;
      } | null;
      if (!saved?.done || !saved.date || !Array.isArray(saved.moves) || saved.moves.length === 0) {
        return;
      }
      const today = new Date().toISOString().slice(0, 10);
      if (saved.date !== today) return;
      if (syncedDailyDateRef.current === saved.date) return;
      const alreadySaved = profile.daily.recentDays.some((d) => d.date === saved.date);
      if (alreadySaved) {
        syncedDailyDateRef.current = saved.date;
        return;
      }
      syncedDailyDateRef.current = saved.date;
      void recordDailyResult(saved.date, saved.moves);
    } catch {
      // Ignore storage errors
    }
  }, [user, profile, recordDailyResult]);

  const signIn = useCallback(() => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    window.location.assign(`/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // Clear local state regardless
    }
    syncedDailyDateRef.current = null;
    setUser(null);
    setProfile(null);
  }, []);

  const deleteAccount = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/profile", {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok) return false;
      syncedDailyDateRef.current = null;
      setUser(null);
      setProfile(null);
      return true;
    } catch {
      return false;
    }
  }, []);

  const updateNickname = useCallback(async (nickname: string): Promise<UserProfile | null> => {
    try {
      const res = await fetch("/api/profile/nickname", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ nickname }),
      });
      if (!res.ok) return null;
      const next = (await res.json()) as UserProfile;
      setUser(next.user);
      setProfile(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  return {
    loading,
    configured,
    user,
    profile,
    authError,
    dismissAuthError,
    signIn,
    signOut,
    deleteAccount,
    refreshProfile,
    updateNickname,
    recordDailyResult,
  };
}
