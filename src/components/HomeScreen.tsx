import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Dices,
  DoorOpen,
  Eye,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import { Popup, Spirit, Title } from "./Arcade";
import {
  sanitizePlayerName,
  sanitizeRoomCode,
  type PublicRoomSummary,
  type RoomVisibility,
} from "@shared/protocol";
import { dailyMenuLabel } from "@src/lib/dailyProgress";
import { sfx } from "@src/lib/sfx";

interface HomeScreenProps {
  playerName: string;
  onDaily: () => void;
  onChangePlayerName: (name: string) => void;
  onJoinRoom: (roomCode: string, asSpectator?: boolean) => void;
}

const nicknames = [
  "BooBerry",
  "SpectralSam",
  "GrimGrin",
  "VioletHex",
  "ToastGhost",
  "LunarLynx",
  "PhantomFox",
  "SpookyKiwi",
  "Wisp",
  "Banshee",
  "CryptKid",
  "NightOwl",
];

export function HomeScreen({
  playerName,
  onChangePlayerName,
  onJoinRoom,
  onDaily,
}: HomeScreenProps) {
  const [dailyLabel] = useState(dailyMenuLabel);
  const [visibility, setVisibility] = useState<RoomVisibility>("public");
  const [joinCode, setJoinCode] = useState("");
  const [joinAsSpectator, setJoinAsSpectator] = useState(false);
  const [creatingSolo, setCreatingSolo] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [refreshingRooms, setRefreshingRooms] = useState(false);
  const [panel, setPanel] = useState<"host" | "join" | "rooms" | null>(null);
  const [offline, setOffline] = useState(false);
  const busy = creatingSolo || creatingRoom;
  const open = (next: typeof panel) => {
    if (busy) return;
    sfx.unlock();
    sfx.hoverTick();
    setActionError(null);
    setPanel(next);
  };

  const fetchRooms = useCallback(async (isManual = false) => {
    if (isManual) setRefreshingRooms(true);
    try {
      const res = await fetch("/api/rooms", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load lobbies");
      const data = (await res.json()) as { rooms?: PublicRoomSummary[] };
      setOffline(false);
      setRooms(Array.isArray(data.rooms) ? data.rooms : []);
    } catch {
      setOffline(true);
    } finally {
      setLoadingRooms(false);
      if (isManual) setRefreshingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (panel !== "rooms") return;
    void fetchRooms(false);
    const id = window.setInterval(() => {
      void fetchRooms(false);
    }, 5000);
    return () => window.clearInterval(id);
  }, [fetchRooms, panel]);

  const createRoom = async (soloWithBots: boolean) => {
    sfx.unlock();
    setActionError(null);
    if (soloWithBots) {
      setCreatingSolo(true);
    } else {
      setCreatingRoom(true);
    }

    try {
      const safeName = sanitizePlayerName(playerName);
      onChangePlayerName(safeName);

      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hostName: safeName,
          soloWithBots,
          rules: soloWithBots ? { visibility: "private" } : { visibility },
        }),
      });
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errPayload?.error || "Could not create room");
      }
      const data = (await res.json()) as { roomCode: string };
      sfx.roundStartChime();
      onJoinRoom(data.roomCode, false);
    } catch (err) {
      sfx.rejectBuzz();
      setActionError(err instanceof Error ? err.message : "Could not create room");
    } finally {
      setCreatingSolo(false);
      setCreatingRoom(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sfx.unlock();
    const cleaned = sanitizeRoomCode(joinCode);
    if (cleaned.length < 4) {
      sfx.rejectBuzz();
      setActionError("Enter a valid room code (e.g. X7K2P).");
      return;
    }
    setActionError(null);
    const safeName = sanitizePlayerName(playerName);
    onChangePlayerName(safeName);
    sfx.playerJoinBlip();
    onJoinRoom(cleaned, joinAsSpectator);
  };

  const handleQuickLobbyJoin = (roomCode: string, asSpectator: boolean) => {
    sfx.unlock();
    const safeName = sanitizePlayerName(playerName);
    onChangePlayerName(safeName);
    sfx.playerJoinBlip();
    onJoinRoom(roomCode, asSpectator);
  };

  const error = actionError && (
    <p role="alert" className="error">
      {actionError}
    </p>
  );
  return (
    <div className="title-screen">
      <div className="marquee">
        <Title />
        <p>
          Add a letter. <strong>Don’t finish the word.</strong>
        </p>
      </div>
      <section className="menu window" aria-label="Play Ghosted">
        <div className="mascot boo">
          <Spirit />
          <i />
          <i />
        </div>
        <div className="mascot hex">
          <Spirit color="#ff9ace" cheeky />
          <i />
          <i />
        </div>
        <label htmlFor="nickname" className="pixel">
          Nickname
        </label>
        <div className="entry">
          <Spirit color="#c2abff" />
          <input
            id="nickname"
            disabled={busy}
            autoComplete="nickname"
            maxLength={18}
            placeholder="GhostPlayer"
            value={playerName}
            onChange={(e) => onChangePlayerName(e.target.value)}
          />
          <button
            className="icon-btn"
            disabled={busy}
            title="Random nickname"
            aria-label="Random nickname"
            onClick={() => {
              const choices = nicknames.filter((n) => n !== playerName);
              onChangePlayerName(choices[Math.floor(Math.random() * choices.length)]);
              sfx.unlock();
              sfx.letterLock(1);
            }}
          >
            <Dices />
          </button>
        </div>
        {!panel && error}
        <button className="push primary solo" disabled={busy} onClick={() => void createRoom(true)}>
          <svg width="20" height="22" viewBox="0 0 10 11" fill="currentColor" aria-hidden="true">
            <path d="M1 0H3V1H5V2H7V3H9V4H10V7H9V8H7V9H5V10H3V11H1Z" />
          </svg>
          {creatingSolo ? "Summoning bots…" : "Play Solo vs Bots"}
        </button>
        <div className="pair">
          <button className="push" disabled={busy} onClick={() => open("host")}>
            <Plus />
            Create Room
          </button>
          <button className="push" disabled={busy} onClick={() => open("join")}>
            <DoorOpen />
            Join Room
          </button>
        </div>
        <button className="daily-link" disabled={busy} onClick={onDaily}>
          <CalendarDays />
          Daily puzzle
          <span>{dailyLabel}</span>
          <ChevronRight />
        </button>
        <button className="browse" disabled={busy} onClick={() => open("rooms")}>
          <Globe />
          Browse public rooms
          <ChevronRight />
        </button>
      </section>
      <footer className="home-legal" aria-label="Legal">
        <a href="/privacy">Privacy Policy</a>
        <span aria-hidden="true">·</span>
        <a href="/terms">Terms of Service</a>
        <span aria-hidden="true">·</span>
        <a href="/third-party-notices.txt">Notices</a>
      </footer>

      {panel === "host" && (
        <Popup title="Create a room" close={() => open(null)}>
          <p>
            Invite friends by link or room code. You can set the rules and add bots in the lobby.
          </p>
          <div className="options">
            <button aria-pressed={visibility === "public"} onClick={() => setVisibility("public")}>
              <Globe />
              Public
            </button>
            <button
              aria-pressed={visibility === "private"}
              onClick={() => setVisibility("private")}
            >
              <Lock />
              Private
            </button>
          </div>
          <p>
            {visibility === "public"
              ? "Anyone can find this room in the public list."
              : "Only people with your link or code can join."}
          </p>
          {error}
          <button className="push primary" disabled={busy} onClick={() => void createRoom(false)}>
            {creatingRoom ? "Creating…" : "Create Room"} <ArrowRight />
          </button>
        </Popup>
      )}
      {panel === "join" && (
        <Popup title="Join a room" close={() => open(null)}>
          <form onSubmit={handleJoinSubmit}>
            <label htmlFor="code" className="pixel">
              Room code or invite link
            </label>
            <div className="entry">
              <input
                id="code"
                autoFocus
                autoComplete="off"
                placeholder="X7K2P"
                value={joinCode}
                autoCapitalize="characters"
                spellCheck={false}
                onChange={(e) => {
                  const value = e.target.value.trim();
                  const invite = value.match(/(?:[?&]room=|\/r\/)([a-z0-9]{4,8})(?=[/?&#]|$)/i);
                  setActionError(null);
                  setJoinCode(sanitizeRoomCode(invite?.[1] ?? value));
                }}
              />
            </div>
            <div className="options">
              <button
                type="button"
                aria-pressed={!joinAsSpectator}
                onClick={() => setJoinAsSpectator(false)}
              >
                <Users />
                Play
              </button>
              <button
                type="button"
                aria-pressed={joinAsSpectator}
                onClick={() => setJoinAsSpectator(true)}
              >
                <Eye />
                Watch
              </button>
            </div>
            {error}
            <button className="push primary">
              {joinAsSpectator ? "Watch Room" : "Join Room"} <ArrowRight />
            </button>
          </form>
        </Popup>
      )}
      {panel === "rooms" && (
        <Popup title="Public rooms" close={() => open(null)}>
          <div className="spread">
            <span className="muted">
              {offline
                ? "Couldn't refresh rooms"
                : loadingRooms
                  ? "Searching…"
                  : `${rooms.length} room${rooms.length === 1 ? "" : "s"}`}
            </span>
            <button className="link" onClick={() => void fetchRooms(true)}>
              <RefreshCw className={refreshingRooms ? "animate-spin" : ""} />
              Refresh
            </button>
          </div>
          {!loadingRooms && !rooms.length && (
            <div className="empty">
              <Spirit color="#b4a1f9" />
              <h3>{offline ? "Connection lost" : "It’s quiet in here…"}</h3>
              <p>{offline ? "Try refreshing in a moment." : "Be the first to host a room."}</p>
            </div>
          )}
          {rooms.map((room) => (
            <div key={room.roomCode} className="spread room-listing">
              <div className="min-w-0">
                <strong className="block truncate">
                  {room.hostName} · {room.roomCode}
                </strong>
                <small>
                  {room.playerCount}/{room.maxPlayers} players · {room.rules.turnSeconds}s ·{" "}
                  {room.rules.strikeWord} ·{" "}
                  {room.phase === "lobby" ? "Lobby" : room.phase === "game_over" ? "Game over" : "Live"}
                </small>
              </div>
              {room.phase === "lobby" && room.playerCount < room.maxPlayers && (
                <button
                  className="link ml-auto"
                  onClick={() => handleQuickLobbyJoin(room.roomCode, false)}
                >
                  Join
                </button>
              )}
              <button
                className="icon-btn"
                title="Watch room"
                aria-label={`Watch ${room.roomCode}`}
                onClick={() => handleQuickLobbyJoin(room.roomCode, true)}
              >
                <Eye />
              </button>
            </div>
          ))}
          <button
            className="push primary"
            onClick={() => {
              setVisibility("public");
              open("host");
            }}
          >
            <Plus />
            Create Room
          </button>
        </Popup>
      )}
    </div>
  );
}
