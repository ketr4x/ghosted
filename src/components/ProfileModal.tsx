import { useEffect, useState } from "react";
import {
  Award,
  CalendarDays,
  Check,
  Copy,
  Crown,
  Flame,
  LogOut,
  RefreshCw,
  Swords,
  Trash2,
  Trophy,
} from "lucide-react";
import { DAILY_GOAL } from "@shared/daily";
import { computePlayerBadge, utcDateToday, type UserProfile } from "@shared/profile";
import { sanitizePlayerName } from "@shared/protocol";
import { Popup, Spirit, Strikes } from "./Arcade";
import { sfx } from "@src/lib/sfx";

export function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
      />
      <path
        fill="#34A853"
        d="M3.6 7.4l3.2 2.4C7.7 7.6 9.7 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 8.3 2.5 5.1 4.6 3.6 7.4z"
      />
      <path
        fill="#FBBC05"
        d="M12 21.5c2.5 0 4.6-.8 6.2-2.3l-2.9-2.4c-.8.6-1.8 1-3.3 1-3.8 0-5.2-2.5-5.4-3.8l-3.2 2.5c1.5 3 4.7 5 8.6 5z"
      />
      <path
        fill="#4285F4"
        d="M21.1 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.4-1.2 2.5-2.1 3.1l2.9 2.4c1.7-1.6 2.9-4 2.9-7.8z"
      />
    </svg>
  );
}

export function UserAvatar({
  picture,
  name,
  size = 26,
}: {
  picture?: string;
  name: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  if (!picture || failed) {
    return (
      <span className="avatar-fallback" style={{ width: size, height: size }}>
        <Spirit />
      </span>
    );
  }
  return (
    <img
      src={picture}
      alt={name}
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      className="avatar-img"
      onError={() => setFailed(true)}
    />
  );
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

function formatUtcDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
}

interface ProfileModalProps {
  profile: UserProfile;
  onClose: () => void;
  onRefresh: () => Promise<UserProfile | null>;
  onUpdateNickname: (nickname: string) => Promise<UserProfile | null>;
  onChangeLocalNickname: (nickname: string) => void;
  onSignOut: () => Promise<void>;
  onDeleteAccount: () => Promise<boolean>;
  onOpenDaily?: () => void;
}

type ProfileTab = "overview" | "matches" | "daily";

export function ProfileModal({
  profile,
  onClose,
  onRefresh,
  onUpdateNickname,
  onChangeLocalNickname,
  onSignOut,
  onDeleteAccount,
  onOpenDaily,
}: ProfileModalProps) {
  const [tab, setTab] = useState<ProfileTab>("overview");
  const [refreshing, setRefreshing] = useState(false);
  const [nicknameInput, setNicknameInput] = useState(profile.user.nickname);
  const [savingNick, setSavingNick] = useState(false);
  const [savedNick, setSavedNick] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setNicknameInput(profile.user.nickname);
  }, [profile.user.nickname]);

  useEffect(() => {
    void onRefresh();
  }, [onRefresh]);

  const mp = profile.multiplayer;
  const daily = profile.daily;
  const badge = computePlayerBadge(profile);

  const winRate = mp.matchesPlayed > 0 ? Math.round((mp.matchesWon / mp.matchesPlayed) * 100) : 0;
  const totalChallenges = mp.challengesWon + mp.challengesLost;
  const challengeRate =
    totalChallenges > 0 ? Math.round((mp.challengesWon / totalChallenges) * 100) : 0;
  const dailyWinRate = daily.played > 0 ? Math.round((daily.won / daily.played) * 100) : 0;
  const humanMatches = Math.max(0, mp.matchesPlayed - mp.soloMatchesPlayed);
  const humanWins = Math.max(0, mp.matchesWon - mp.soloMatchesWon);

  const todayUtc = utcDateToday();
  const playedToday = daily.recentDays.some((d) => d.date === todayUtc);
  const cleanedNick = sanitizePlayerName(nicknameInput);
  const nickDirty = nicknameInput.trim().length > 0 && cleanedNick !== profile.user.nickname;

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickDirty || savingNick) return;
    setSavingNick(true);
    const updated = await onUpdateNickname(cleanedNick);
    setSavingNick(false);
    if (updated) {
      onChangeLocalNickname(updated.user.nickname);
      sfx.letterLock(2);
      setSavedNick(true);
      window.setTimeout(() => setSavedNick(false), 1800);
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await onRefresh();
    setRefreshing(false);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    await onSignOut();
    onClose();
  };

  const handleDeleteAccount = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);
    const ok = await onDeleteAccount();
    setDeleting(false);
    if (ok) {
      onClose();
    } else {
      setDeleteError("Could not delete account right now. Please try again.");
    }
  };

  return (
    <Popup title="Your profile" close={onClose} className="profile-modal">
      <div className="profile-hero">
        <UserAvatar picture={profile.user.picture} name={profile.user.name} size={54} />
        <div className="min-w-0 flex-1">
          <strong className="profile-name truncate">{profile.user.name}</strong>
          {profile.user.email && <small className="muted block truncate">{profile.user.email}</small>}
        </div>
        <button
          className="icon-btn"
          onClick={() => void handleRefresh()}
          title="Refresh stats"
          aria-label="Refresh stats"
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} />
        </button>
      </div>

      <form className="profile-nick-row" onSubmit={(e) => void handleSaveNickname(e)}>
        <label htmlFor="profile-nickname" className="pixel">
          Game nickname
        </label>
        <div className="profile-nick-controls">
          <div className="entry">
            <Spirit color="#68ffdb" />
            <input
              id="profile-nickname"
              maxLength={18}
              value={nicknameInput}
              onChange={(e) => setNicknameInput(e.target.value)}
              placeholder="GhostPlayer"
            />
          </div>
          <button
            type="submit"
            className={nickDirty ? "push primary" : "push"}
            disabled={!nickDirty || savingNick}
          >
            {savedNick ? (
              <>
                <Check /> Saved
              </>
            ) : savingNick ? (
              "Saving…"
            ) : (
              "Save"
            )}
          </button>
        </div>
      </form>

      <div className="profile-badge" style={{ borderColor: `${badge.accent}55` }}>
        <Award style={{ color: badge.accent }} />
        <div className="min-w-0">
          <b className="pixel" style={{ color: badge.accent }}>
            {badge.title}
          </b>
          <small className="muted block">{badge.subtitle}</small>
        </div>
      </div>

      <div className="options profile-tabs" role="tablist" aria-label="Stats sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "overview"}
          aria-pressed={tab === "overview"}
          onClick={() => setTab("overview")}
        >
          <Trophy />
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "matches"}
          aria-pressed={tab === "matches"}
          onClick={() => setTab("matches")}
        >
          <Swords />
          Matches ({mp.matchesPlayed})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "daily"}
          aria-pressed={tab === "daily"}
          onClick={() => setTab("daily")}
        >
          <CalendarDays />
          Daily ({daily.played})
        </button>
      </div>

      {tab === "overview" && (
        <div className="profile-section">
          <div className="stat-grid">
            <div className="stat-tile">
              <span className="pixel">Win rate</span>
              <strong className="mint">{mp.matchesPlayed ? `${winRate}%` : "—"}</strong>
              <small className="muted">
                {mp.matchesWon}W · {mp.matchesLost}L
              </small>
            </div>
            <div className="stat-tile">
              <span className="pixel">Win streak</span>
              <strong className="gold">{mp.currentWinStreak}</strong>
              <small className="muted">Best {mp.bestWinStreak}</small>
            </div>
            <div className="stat-tile">
              <span className="pixel">Daily streak</span>
              <strong className="gold">{daily.currentStreak}</strong>
              <small className="muted">
                Best {daily.bestStreak} · {daily.won} solved
              </small>
            </div>
            <div className="stat-tile">
              <span className="pixel">Challenges</span>
              <strong className="mint">{totalChallenges ? `${challengeRate}%` : "—"}</strong>
              <small className="muted">
                {mp.challengesWon}/{totalChallenges} won
              </small>
            </div>
          </div>

          <div className="stat-ledger">
            <div className="spread">
              <span>Matches played</span>
              <b>
                {mp.matchesPlayed}
                {mp.soloMatchesPlayed > 0 && (
                  <small className="muted"> ({mp.soloMatchesPlayed} vs bots)</small>
                )}
              </b>
            </div>
            <div className="spread">
              <span>Rounds played</span>
              <b>{mp.roundsPlayed}</b>
            </div>
            <div className="spread">
              <span>Letters played</span>
              <b>{mp.lettersPlayed.toLocaleString()}</b>
            </div>
            <div className="spread">
              <span>Bluffs survived</span>
              <b className="mint">{mp.bluffsSurvived}</b>
            </div>
            <div className="spread">
              <span>Trap words completed</span>
              <b className="pink">{mp.wordsCompleted}</b>
            </div>
            <div className="spread">
              <span>Times ghosted</span>
              <b>{mp.ghostedCount}</b>
            </div>
            <div className="spread">
              <span>Perfect daily runs</span>
              <b className="gold">{daily.perfectRuns}</b>
            </div>
          </div>
        </div>
      )}

      {tab === "matches" && (
        <div className="profile-section">
          <div className="stat-grid compact">
            <div className="stat-tile">
              <span className="pixel">Multiplayer</span>
              <strong>{humanMatches}</strong>
              <small className="muted">{humanWins} won</small>
            </div>
            <div className="stat-tile">
              <span className="pixel">Solo vs Bots</span>
              <strong>{mp.soloMatchesPlayed}</strong>
              <small className="muted">{mp.soloMatchesWon} won</small>
            </div>
          </div>

          {profile.recentMatches.length === 0 ? (
            <div className="empty">
              <Spirit color="#b4a1f9" />
              <h3>No matches recorded yet</h3>
              <p>Finish a solo or multiplayer match while signed in and it’ll show up here.</p>
            </div>
          ) : (
            <div className="history-list">
              {profile.recentMatches.map((m) => {
                const isSolo = m.humanCount <= 1 && m.botCount >= 1;
                return (
                  <div key={m.matchId} className={m.won ? "history-row won" : "history-row"}>
                    <div className="history-rank">
                      {m.won ? (
                        <Crown size={18} className="gold" />
                      ) : (
                        <span className="muted">#{m.placement}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="spread gap-2">
                        <strong className="truncate">
                          {m.won ? "Victory" : `Won by ${m.winnerName}`}
                        </strong>
                        <small className="muted shrink-0">{formatRelativeTime(m.playedAt)}</small>
                      </div>
                      <small className="muted block">
                        {m.roomCode} · {isSolo ? `Solo vs ${m.botCount} bots` : `${m.playerCount} players`} ·{" "}
                        {m.rounds} {m.rounds === 1 ? "round" : "rounds"}
                      </small>
                      <div className="history-meta">
                        <Strikes word={m.strikeWord} count={m.strikes} />
                        <small className="muted">
                          {m.lettersPlayed} letters
                          {m.challengesWon > 0 && ` · ${m.challengesWon} chal won`}
                          {m.bluffsSurvived > 0 && ` · ${m.bluffsSurvived} bluff${m.bluffsSurvived === 1 ? "" : "s"}`}
                        </small>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === "daily" && (
        <div className="profile-section">
          <div className="stat-grid">
            <div className="stat-tile">
              <span className="pixel">Solved</span>
              <strong className="mint">{daily.played ? `${dailyWinRate}%` : "—"}</strong>
              <small className="muted">
                {daily.won} of {daily.played}
              </small>
            </div>
            <div className="stat-tile">
              <span className="pixel">Streak</span>
              <strong className="gold">
                <Flame size={18} className="inline -mt-1 mr-0.5" />
                {daily.currentStreak}
              </strong>
              <small className="muted">Best {daily.bestStreak}</small>
            </div>
            <div className="stat-tile">
              <span className="pixel">Perfect</span>
              <strong className="gold">{daily.perfectRuns}</strong>
              <small className="muted">0 strikes</small>
            </div>
            <div className="stat-tile">
              <span className="pixel">Safe moves</span>
              <strong>{daily.totalSafeMoves}</strong>
              <small className="muted">{daily.totalStrikes} strikes total</small>
            </div>
          </div>

          {!playedToday && onOpenDaily && (
            <button
              className="daily-link mt-4"
              onClick={() => {
                onClose();
                onOpenDaily();
              }}
            >
              <CalendarDays />
              Play today’s daily puzzle
              <span>{DAILY_GOAL} safe moves</span>
            </button>
          )}

          {daily.recentDays.length === 0 ? (
            <div className="empty">
              <Spirit color="#ffd27d" cheeky />
              <h3>No daily runs yet</h3>
              <p>Complete today’s daily puzzle to start building a streak.</p>
            </div>
          ) : (
            <div className="history-list">
              {daily.recentDays.map((day) => (
                <div key={day.date} className={day.won ? "history-row won" : "history-row"}>
                  <span className="seed-chip">{day.seed.toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <div className="spread gap-2">
                      <strong>{formatUtcDate(day.date)}</strong>
                      <span className={day.won ? "pixel mint" : "pixel pink"}>
                        {day.won ? (day.strikes === 0 ? "Perfect" : "Solved") : "Ghosted"}
                      </span>
                    </div>
                    <small className="muted">
                      {day.score}/{DAILY_GOAL} safe moves · {day.strikes}{" "}
                      {day.strikes === 1 ? "strike" : "strikes"}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="profile-footer">
        {confirmDelete ? (
          <div className="delete-confirm">
            <p>
              Permanently delete your Ghosted profile, match history, and daily streaks? This
              cannot be undone.
            </p>
            {deleteError && (
              <p className="error" role="alert">
                {deleteError}
              </p>
            )}
            <div className="pair">
              <button
                type="button"
                className="push"
                disabled={deleting}
                onClick={() => {
                  setConfirmDelete(false);
                  setDeleteError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="push danger"
                disabled={deleting}
                onClick={() => void handleDeleteAccount()}
              >
                <Trash2 />
                {deleting ? "Deleting…" : "Delete forever"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="spread">
              <button
                type="button"
                className="link muted-link"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 />
                Delete account
              </button>
              <button
                type="button"
                className="link signout-link"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut />
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </div>
            <div className="profile-legal-links">
              <a href="/privacy">Privacy Policy</a>
              <span aria-hidden="true">·</span>
              <a href="/terms">Terms of Service</a>
            </div>
          </>
        )}
      </div>
    </Popup>
  );
}

export function AuthSetupModal({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const callbackUrl = `${window.location.origin}/api/auth/google/callback`;

  const copyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      sfx.hoverTick();
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <Popup title="Enable Google sign-in" close={onClose}>
      <p>
        Google sign-in is optional and hasn’t been configured on this server yet. You can play as a
        guest anytime, or enable Google accounts to track lifetime stats and daily streaks.
      </p>
      <ol className="rules">
        <li>
          Create an <b>OAuth 2.0 Web Client</b> in Google Cloud Console with this authorized
          redirect URI:
        </li>
      </ol>
      <div className="setup-code spread">
        <code className="truncate">{callbackUrl}</code>
        <button className="icon-btn" onClick={() => void copyCallback()} aria-label="Copy URI">
          {copied ? <Check className="mint" /> : <Copy />}
        </button>
      </div>
      <ol className="rules" style={{ counterReset: "step 1" }}>
        <li>
          Add <b>GOOGLE_CLIENT_ID</b> and <b>GOOGLE_CLIENT_SECRET</b> to <code>.dev.vars</code>{" "}
          (for local dev) or your Cloudflare Worker secrets.
        </li>
        <li>Restart the dev server and sign in to start saving your stats.</li>
      </ol>
      <button className="push primary" onClick={onClose}>
        Got it
      </button>
    </Popup>
  );
}
