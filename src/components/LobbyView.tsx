import { useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Check,
  Copy,
  Crown,
  Eye,
  Link2,
  LogOut,
  Play,
  Plus,
  Users,
  X,
} from "lucide-react";
import { Popup, Spirit } from "./Arcade";
import type { BotPersonality, PlayerRole, RoomRules, RoomSnapshot } from "@shared/protocol";
import { sfx } from "@src/lib/sfx";

interface LobbyViewProps {
  snapshot: RoomSnapshot;
  myId: string | null;
  onLeave: () => void;
  onUpdateRules: (rules: Partial<RoomRules>) => void;
  onAddBot: (personality?: BotPersonality) => void;
  onRemoveBot: (botId: string) => void;
  onToggleRole: (role: PlayerRole) => void;
  onKickPlayer: (playerId: string) => void;
  onStartGame: () => void;
  onHelp: () => void;
}

const BOT_PERSONALITIES: { id: BotPersonality; label: string; hint: string }[] = [
  { id: "bluffer", label: "Bluffer", hint: "High-risk fakes" },
  { id: "shark", label: "Shark", hint: "Clinical trap setter" },
  { id: "chaos", label: "Chaos", hint: "Wild edge plays" },
  { id: "tactician", label: "Tactician", hint: "Calculated counters" },
];

export function LobbyView({
  snapshot,
  myId,
  onLeave,
  onUpdateRules,
  onAddBot,
  onRemoveBot,
  onToggleRole,
  onKickPlayer,
  onStartGame,
  onHelp,
}: LobbyViewProps) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const [choosingBot, setChoosingBot] = useState(false);
  const [manualCopy, setManualCopy] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const me = snapshot.players.find((p) => p.id === myId) ?? null;
  const isHost = Boolean(me?.isHost);
  const activePlayers = snapshot.players.filter((p) => p.role === "player");
  const spectators = snapshot.players.filter((p) => p.role === "spectator");
  const openSlots = Math.max(0, snapshot.rules.maxPlayers - activePlayers.length);
  const canStart = isHost && activePlayers.length >= 2;

  const copyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(snapshot.roomCode);
      sfx.hoverTick();
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setManualCopy(snapshot.roomCode);
    }
  };

  const copyInviteLink = async () => {
    try {
      const url = `${window.location.origin}/?room=${snapshot.roomCode}`;
      await navigator.clipboard.writeText(url);
      sfx.playerJoinBlip();
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setManualCopy(window.location.origin + "/?room=" + snapshot.roomCode);
    }
  };

  function rule<K extends keyof RoomRules>(
    key: K,
    title: string,
    choices: RoomRules[K][],
    suffix = "",
  ) {
    return (
      <fieldset>
        <legend>{title}</legend>
        <div className="options">
          {choices.map((value) => (
            <button
              key={value}
              aria-pressed={snapshot.rules[key] === value}
              disabled={!isHost || (key === "maxPlayers" && Number(value) < activePlayers.length)}
              onClick={() => onUpdateRules({ [key]: value })}
            >
              {value}
              {suffix}
            </button>
          ))}
        </div>
      </fieldset>
    );
  }

  return (
    <section className="lobby stage">
      <div className="spread stage-title">
        <h1>Room lobby</h1>
        <button className="link ml-auto mr-2" onClick={onHelp} aria-label="How to play">
          <BookOpen /> <span className="hidden sm:inline">How to play</span>
        </button>
        <button className="link leave" onClick={onLeave}>
          <LogOut /> Leave
        </button>
      </div>
      <div className="window lobby-layout">
        <div className="party">
          <div className="spread invites">
            <button className="room-code" onClick={copyRoomCode} title="Copy room code">
              {snapshot.roomCode} {copiedCode ? <Check /> : <Copy />}
            </button>
            <button className="link" onClick={copyInviteLink}>
              {copiedLink ? (
                <>
                  <Check />
                  Link copied
                </>
              ) : (
                <>
                  <Link2 />
                  Copy invite link
                </>
              )}
            </button>
          </div>
          {manualCopy && (
            <input
              readOnly
              className="entry w-full"
              aria-label="Copy manually"
              value={manualCopy}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
          <div className="spread">
            <h2>
              Players{" "}
              <small>
                {activePlayers.length}/{snapshot.rules.maxPlayers}
              </small>
            </h2>
            {me && (
              <button
                className="link"
                disabled={me.role === "spectator" && !openSlots}
                onClick={() => onToggleRole(me.role === "player" ? "spectator" : "player")}
              >
                {me.role === "player" ? (
                  <>
                    <Eye />
                    Spectate
                  </>
                ) : (
                  <>
                    <Users />
                    Play
                  </>
                )}
              </button>
            )}
          </div>
          {me?.role === "spectator" && (
            <p className="muted mt-2" role="status">
              {openSlots ? "You’re watching. Choose Play to take a seat." : "You’re watching. All seats are full."}
            </p>
          )}
          <div className="roster">
            {activePlayers.map((player) => (
              <div key={player.id} className="member">
                <Spirit color={player.accentColor} cheeky={player.botPersonality === "bluffer"} />
                <div className="min-w-0">
                  <div className="truncate">
                    {player.name}
                    {player.id === myId && " (you)"}
                  </div>
                  <small>
                    {player.isBot
                      ? "Bot · " + player.botPersonality
                      : player.connected
                        ? player.isHost
                          ? "Host"
                          : "Ready"
                        : "Reconnecting…"}
                  </small>
                </div>
                {player.isHost && <Crown size={18} color="#ffcc72" />}
                {isHost && player.id !== myId && (
                  <button
                    className="icon-btn ml-auto"
                    aria-label={`Remove ${player.name}`}
                    onClick={() => (player.isBot ? onRemoveBot(player.id) : onKickPlayer(player.id))}
                  >
                    <X />
                  </button>
                )}
              </div>
            ))}
            {isHost && openSlots > 0 && (
              <button className="add-bot" onClick={() => setChoosingBot(true)}>
                <Plus />
                Add bot
              </button>
            )}
            {!isHost && !activePlayers.length && <p className="muted">Waiting for players…</p>}
          </div>
          {spectators.length > 0 && (
            <p className="muted mt-4">Watching · {spectators.map((p) => p.name).join(", ")}</p>
          )}
        </div>
        <div className={`settings ${rulesOpen ? "expanded" : ""}`}>
          <h2>Game rules</h2>
          <button
            className="rules-toggle"
            aria-expanded={rulesOpen}
            onClick={() => setRulesOpen(!rulesOpen)}
          >
            Game rules
            <small>
              {snapshot.rules.turnSeconds}s · {snapshot.rules.minWordLength}+ ·{" "}
              {snapshot.rules.strikeWord}
            </small>
            {rulesOpen ? <ChevronUp /> : <ChevronDown />}
          </button>
          {rule("visibility", "Visibility", ["public", "private"])}
          {rule("turnSeconds", "Turn timer", [4, 6, 8, 10, 12], "s")}
          {rule("challengeSeconds", "Challenge timer", [6, 8, 10, 12], "s")}
          {rule("strikeWord", "Elimination word", ["GHO", "GHOST", "GHOSTED"])}
          {rule("minWordLength", "Minimum word length", [4, 5], "+ letters")}
          {rule("maxPlayers", "Player limit", [2, 3, 4, 5, 6, 7, 8])}
        </div>
        <div className="launch">
          {isHost ? (
            <>
              {!canStart && <p className="muted mb-3">Invite a friend or add a bot to start.</p>}
              <button
                className="push primary"
                disabled={!canStart}
                onClick={() => {
                  sfx.unlock();
                  onStartGame();
                }}
              >
                <Play fill="currentColor" /> Start Game
              </button>
            </>
          ) : (
            <p className="muted">Waiting for the host to start…</p>
          )}
        </div>
      </div>
      {choosingBot && (
        <Popup title="Add a bot" close={() => setChoosingBot(false)}>
          <div className="bot-options">
            {BOT_PERSONALITIES.map((persona, i) => (
              <button
                key={persona.id}
                className="member bot-choice"
                onClick={() => {
                  onAddBot(persona.id);
                  setChoosingBot(false);
                }}
              >
                <Spirit color={["#ff9ace", "#68ffdb", "#ffcb79", "#b8a0ff"][i]} cheeky={i === 0} />
                <span>
                  {persona.label}
                  <small>{persona.hint}</small>
                </span>
                <Plus className="ml-auto" />
              </button>
            ))}
          </div>
          <button
            className="push primary"
            onClick={() => {
              onAddBot();
              setChoosingBot(false);
            }}
          >
            Random bot
          </button>
        </Popup>
      )}
    </section>
  );
}
