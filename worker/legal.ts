const LAST_UPDATED = "December 31, 2026";
const REPO_URL = "https://github.com/ketr4x/ghosted";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderLegalShell(opts: {
  title: string;
  description: string;
  heading: string;
  active: "privacy" | "terms";
  bodyHtml: string;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#0c0824" />
  <title>${escapeHtml(opts.title)}</title>
  <meta name="description" content="${escapeHtml(opts.description)}" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <style>
    :root {
      --bg: #0c0824;
      --panel: #191334;
      --panel-alt: #100b29;
      --border: #554681;
      --text: #faf8ff;
      --muted: #b9b1d7;
      --mint: #68ffdb;
      --pink: #ff83ac;
      --gold: #ffd27d;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100svh;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top, #1f1448 0%, var(--bg) 62%);
      color: var(--text);
      line-height: 1.65;
    }
    header {
      max-width: 820px;
      margin: 0 auto;
      padding: 24px 20px 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: var(--text);
      text-decoration: none;
      font-weight: 800;
      font-size: 20px;
      letter-spacing: 0.06em;
    }
    .nav {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .nav a {
      color: var(--muted);
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
      padding: 7px 12px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: #171132;
    }
    .nav a:hover, .nav a[aria-current="page"] {
      color: var(--mint);
      border-color: var(--mint);
    }
    main {
      max-width: 820px;
      margin: 18px auto 56px;
      padding: 0 20px;
    }
    article {
      background: linear-gradient(165deg, #241a47 0%, var(--panel) 75%);
      border: 2px solid #66539f;
      border-radius: 20px;
      padding: clamp(22px, 4vw, 40px);
      box-shadow: 0 0 0 5px #0b0722, 0 18px 44px rgba(9, 6, 26, 0.65);
    }
    h1 {
      margin: 0 0 6px;
      font-size: clamp(26px, 4.5vw, 36px);
      line-height: 1.15;
    }
    .updated {
      color: var(--muted);
      font-size: 14px;
      margin: 0 0 26px;
    }
    h2 {
      margin: 28px 0 10px;
      font-size: 20px;
      color: var(--mint);
      line-height: 1.3;
    }
    p, li {
      color: #e6e0fb;
      margin: 0 0 12px;
    }
    ul {
      padding-left: 22px;
      margin: 0 0 16px;
    }
    li { margin-bottom: 8px; }
    strong { color: var(--text); }
    a { color: var(--mint); }
    code {
      background: var(--panel-alt);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 1px 6px;
      font-size: 0.9em;
      color: var(--gold);
    }
    .callout {
      background: var(--panel-alt);
      border: 1px solid var(--border);
      border-left: 4px solid var(--mint);
      border-radius: 12px;
      padding: 14px 16px;
      margin: 18px 0;
    }
    .callout p:last-child { margin-bottom: 0; }
    footer {
      max-width: 820px;
      margin: 0 auto 36px;
      padding: 0 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      color: var(--muted);
      font-size: 14px;
    }
    footer a { color: var(--muted); text-decoration: none; }
    footer a:hover { color: var(--text); text-decoration: underline; }
    .footer-links { display: flex; gap: 16px; flex-wrap: wrap; }
  </style>
</head>
<body>
  <header>
    <a class="brand" href="/">
      <img src="/favicon.svg" width="24" height="27" alt="" />
      <span>GHOSTED</span>
    </a>
    <nav class="nav" aria-label="Legal navigation">
      <a href="/">Back to game</a>
      <a href="/privacy"${opts.active === "privacy" ? ' aria-current="page"' : ""}>Privacy Policy</a>
      <a href="/terms"${opts.active === "terms" ? ' aria-current="page"' : ""}>Terms of Service</a>
    </nav>
  </header>
  <main>
    <article>
      <h1>${escapeHtml(opts.heading)}</h1>
      <p class="updated">Last updated: ${LAST_UPDATED}</p>
      ${opts.bodyHtml}
    </article>
  </main>
  <footer>
    <span>Ghosted — Real-Time Word Bluffing Party Game</span>
    <div class="footer-links">
      <a href="/">Play Ghosted</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
      <a href="/third-party-notices.txt">Third-party notices</a>
    </div>
  </footer>
</body>
</html>`;
}

export function renderPrivacyPage(opts: { origin: string; supportEmail?: string }): string {
  const safeOrigin = escapeHtml(opts.origin);
  const contactHtml = opts.supportEmail?.trim()
    ? `Contact us at <a href="mailto:${escapeHtml(opts.supportEmail.trim())}">${escapeHtml(opts.supportEmail.trim())}</a> or open an issue on <a href="${REPO_URL}/issues" rel="noopener noreferrer">GitHub</a>.`
    : `Open an issue or contact the project maintainer via the <a href="${REPO_URL}/issues" rel="noopener noreferrer">Ghosted GitHub repository</a>.`;

  const bodyHtml = `
    <p>
      <strong>Ghosted</strong> (available at <code>${safeOrigin}</code>) is a real-time multiplayer word
      bluffing game and daily word puzzle. This Privacy Policy explains what information Ghosted collects,
      how it is used, and how you can delete your data.
    </p>

    <div class="callout">
      <p>
        <strong>Signing in with Google is completely optional.</strong> You can play multiplayer rooms,
        solo games against bots, and the daily puzzle as a guest without creating an account or sharing
        any personal information with us.
      </p>
    </div>

    <h2>1. Information We Collect</h2>
    <p><strong>When you play as a guest:</strong></p>
    <ul>
      <li>We do not collect your email address, Google profile, or persistent account history.</li>
      <li>Your browser stores your chosen nickname, sound settings (mute and volume), and local daily puzzle progress in <code>localStorage</code>, plus a temporary per-room reconnect token in <code>sessionStorage</code>.</li>
      <li>Active game room state (such as your in-room nickname and round moves) is held temporarily in Cloudflare Durable Objects so players in the room can play together, and abandoned rooms are automatically wiped after 30 minutes of inactivity.</li>
    </ul>

    <p><strong>When you choose to sign in with Google:</strong></p>
    <p>
      Ghosted requests only basic Google Sign-In profile scopes (<code>openid</code>, <code>email</code>,
      and <code>profile</code>). Specifically, we receive and store:
    </p>
    <ul>
      <li><strong>Google account ID (<code>sub</code>):</strong> A unique identifier used solely to link your Ghosted stats to your account.</li>
      <li><strong>Display name &amp; given name:</strong> Shown in your private profile dialog and used to suggest your initial game nickname.</li>
      <li><strong>Email address:</strong> Shown only inside your private profile dialog so you can confirm which Google account is signed in.</li>
      <li><strong>Profile picture URL:</strong> Displayed in your header badge and private profile dialog.</li>
      <li><strong>Gameplay statistics:</strong> Your Ghosted nickname, multiplayer match stats (wins, losses, streaks, rounds, letters played, challenges, bluffs survived, recent match summaries), and daily puzzle results and streaks.</li>
    </ul>
    <p>
      Ghosted does <strong>not</strong> request access to Gmail, Google Drive, Google Calendar, Contacts,
      or any other sensitive or restricted Google APIs.
    </p>

    <h2>2. How We Use Your Information</h2>
    <ul>
      <li>Authenticate your optional sign-in session securely across page loads and game room WebSockets.</li>
      <li>Save and display your lifetime multiplayer statistics, match history, and daily puzzle streaks across devices.</li>
      <li>Sync your preferred in-game nickname across sessions.</li>
    </ul>
    <p>
      Other players in a game room only see your chosen <strong>in-game nickname</strong> and match activity—never
      your email address or Google account ID.
    </p>
    <p>
      We do <strong>not</strong> sell your personal information, share it with data brokers, or use it for
      targeted advertising or third-party analytics tracking.
    </p>

    <h2>3. Google API Services User Data Policy (Limited Use)</h2>
    <p>
      Ghosted’s use and transfer of information received from Google APIs adheres to the
      <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer">Google API Services User Data Policy</a>,
      including the Limited Use requirements. Google user data is used exclusively to provide user-facing
      authentication, profile display, and game statistics within Ghosted.
    </p>

    <h2>4. Cookies &amp; Local Storage</h2>
    <ul>
      <li><code>ghosted_session</code> (<code>HttpOnly</code>, <code>SameSite=Lax</code>, <code>Secure</code> on HTTPS): HMAC-signed session cookie keeping you signed in for up to 30 days.</li>
      <li><code>ghosted_oauth</code> (<code>HttpOnly</code>, <code>SameSite=Lax</code>, 10-minute expiry): Short-lived cookie used only during the Google OAuth login handshake to verify PKCE and CSRF state, then immediately cleared.</li>
      <li>Browser <code>localStorage</code> / <code>sessionStorage</code>: Stores your nickname, sound settings, local daily puzzle state, and private per-room reconnection token.</li>
    </ul>

    <h2>5. Data Storage, Sub-Processors &amp; Security</h2>
    <p>
      Ghosted relies on two infrastructure/service providers to operate:
      <strong>Cloudflare</strong> (Workers and isolated per-user SQLite-backed Durable Objects for
      hosting, rooms, and optional profile storage) and <strong>Google</strong> (OAuth 2.0
      authentication, only when you choose to sign in).
    </p>
    <p>
      All production traffic is encrypted in transit over HTTPS/WSS. OAuth uses PKCE
      (<code>S256</code>) and signed state tokens, session cookies are HMAC-signed and
      <code>HttpOnly</code> with server-side revocation on sign-out, state-changing endpoints and
      WebSockets enforce same-origin checks, and inactive game rooms are automatically purged after
      30 minutes with no connected players.
    </p>

    <h2>6. Data Retention, GDPR Rights &amp; Deleting Your Data</h2>
    <p>
      For optional accounts, we process your Google profile and gameplay data based on your
      <strong>consent</strong> and to provide the account and stats features you request. We retain
      your profile and statistics only for as long as you keep your Ghosted account.
    </p>
    <p>
      Under applicable privacy laws (including the EU GDPR), you have the right to access, correct,
      export, or delete your personal data and withdraw consent at any time:
    </p>
    <ul>
      <li><strong>Access &amp; edit:</strong> View all stored profile details and stats or update your nickname directly in the Profile dialog.</li>
      <li><strong>Delete inside Ghosted:</strong> Open your Profile dialog from the top bar and click <strong>Delete account</strong>. This immediately and permanently deletes your profile, Google account info, match history, and daily puzzle stats from our servers and revokes your session.</li>
      <li><strong>Revoke Google access:</strong> You can also revoke Ghosted’s sign-in access at any time from your <a href="https://myaccount.google.com/permissions" rel="noopener noreferrer">Google Account permissions page</a>.</li>
      <li><strong>Other requests (including data export):</strong> ${contactHtml}</li>
    </ul>

    <h2>7. Children’s Privacy</h2>
    <p>
      Ghosted is not directed to children under 13 (or the minimum age required in your jurisdiction),
      and we do not knowingly collect personal information from children under that age. If you believe a
      child has signed in and provided personal data, please contact us so we can delete it promptly.
    </p>

    <h2>8. Changes &amp; Contact</h2>
    <p>
      We may update this Privacy Policy from time to time; the “Last updated” date at the top reflects
      the most recent revision. Questions or data requests? ${contactHtml}
    </p>
  `;

  return renderLegalShell({
    title: "Privacy Policy — GHOSTED",
    description:
      "Privacy Policy for Ghosted, explaining optional Google Sign-In data usage, cookies, storage, and account deletion.",
    heading: "Privacy Policy",
    active: "privacy",
    bodyHtml,
  });
}

export function renderTermsPage(opts: { origin: string; supportEmail?: string }): string {
  const safeOrigin = escapeHtml(opts.origin);
  const contactHtml = opts.supportEmail?.trim()
    ? `Contact us at <a href="mailto:${escapeHtml(opts.supportEmail.trim())}">${escapeHtml(opts.supportEmail.trim())}</a> or via <a href="${REPO_URL}/issues" rel="noopener noreferrer">GitHub</a>.`
    : `Reach out via the <a href="${REPO_URL}/issues" rel="noopener noreferrer">Ghosted GitHub repository</a>.`;

  const bodyHtml = `
    <p>
      Welcome to <strong>Ghosted</strong> (<code>${safeOrigin}</code>). By accessing or playing Ghosted,
      you agree to these Terms of Service.
    </p>

    <h2>1. The Service</h2>
    <p>
      Ghosted is a free, browser-based multiplayer word game and daily puzzle. You may play as a guest
      without an account, or optionally sign in with Google to save your nickname, lifetime gameplay
      statistics, match history, and daily puzzle streaks.
    </p>

    <h2>2. Acceptable Conduct</h2>
    <ul>
      <li>Choose respectful in-game nicknames and treat other players fairly in public and private rooms.</li>
      <li>Do not attempt to disrupt game rooms, abuse WebSocket connections, exploit bugs, or submit automated/forged gameplay data.</li>
      <li>Room hosts may remove disruptive players from their lobby.</li>
    </ul>

    <h2>3. Accounts &amp; Deletion</h2>
    <p>
      If you sign in with Google, you are responsible for maintaining the security of your Google
      account. You may sign out or permanently delete your Ghosted profile and stored statistics at any
      time from the in-app Profile dialog. See our <a href="/privacy">Privacy Policy</a> for details on
      how account data is handled.
    </p>

    <h2>4. Open Source &amp; Third-Party Notices</h2>
    <p>
      Ghosted is released under the MIT License. Word lists, fonts, icons, and bundled libraries are
      subject to their respective licenses listed in
      <a href="/third-party-notices.txt">Third-party notices</a>.
    </p>

    <h2>5. Availability &amp; Disclaimer</h2>
    <p>
      Ghosted is provided on an <strong>“as is”</strong> and <strong>“as available”</strong> basis,
      without warranties of any kind. We may modify, suspend, or discontinue features or reset ephemeral
      game rooms at any time without notice. To the fullest extent permitted by law, the maintainers are
      not liable for any indirect, incidental, or consequential damages arising from use of the service.
    </p>

    <h2>6. Changes &amp; Contact</h2>
    <p>
      We may update these Terms of Service occasionally by posting the revised version at this URL.
      Continued use of Ghosted after changes take effect constitutes acceptance of the updated terms.
      Questions? ${contactHtml}
    </p>
  `;

  return renderLegalShell({
    title: "Terms of Service — GHOSTED",
    description: "Terms of Service for Ghosted, the real-time word bluffing party game.",
    heading: "Terms of Service",
    active: "terms",
    bodyHtml,
  });
}

export const LEGAL_RESPONSE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "public, max-age=300",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
} as const;
