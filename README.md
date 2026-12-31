# GHOSTED

GHOSTED is a word game for two to eight players. Take turns adding letters to either end of a word. Whoever finishes it takes a strike.

![Four players in round one, with RAN on the board and the left slot selected](assets/turn.png)

The board says `RAN`. You have six seconds. Where do you put the `T`?

- On the right you get `RANT`. That’s a word, so you take a strike.
- On the left you get `TRAN`. If the next player challenges you, type `TRANSIT` and they take the strike instead.

You can also bluff. Play a letter that leaves no possible word and hope the next player adds another letter. Once they do, **they’re the one who has to defend it**.

## Playing a round

Choose **How to play** on the home screen or in the lobby to try a move without starting the clock. The lobby example uses the room’s current rules.

Create a room and share the invite link. Friends can open the link or paste it into **Join Room**. Add bots to fill any empty seats.

On your turn, pick either end with **←** or **→**, then type a letter. On a phone, tap a **+** and use the on-screen keyboard. Other players can see which end you’ve picked and which letter you’re hovering over.

Press **Space** or tap **Challenge** instead of playing a letter to call the previous player’s bluff. They have eight seconds to type a word containing the entire fragment, with everyone watching them type. They can keep guessing until the clock runs out.

By default, only words with four or more letters count. Finishing one, losing a challenge or running out of time earns you a letter in **GHO**. Collect all three and you become a ghost. Ghosts and spectators can see how many words still fit. The last player standing wins.

After the match, the host can choose **Play Again** for an immediate rematch or **Back to lobby** to change the rules, add bots or let spectators take a seat. Both options keep the room code and free disconnected seats.

## Daily puzzle

Choose **Daily puzzle** on the home screen or open `/?daily`. Everyone starts with the same three letters until midnight UTC. Add five letters, one at a time, to either end. Every move must leave a route to eight letters inside a longer word without completing a word along the way.

A complete word or a dead end costs a strike and leaves your previous letters in place. A crossed-out key means you already tried that move. You can’t lose another strike for repeating it. Collect **GHO** and the run ends. You can leave and resume in the same browser. After the run, **Share score** copies your result and a link without revealing your letters.

## Run locally

Use Node.js 24 or 26 and npm.

```sh
git clone https://github.com/ketr4x/ghosted.git
cd ghosted
npm ci
npm run dev
```

Open the URL Vite prints. For a quick game, choose **Play Solo vs Bots**, then **Start Game**. To test multiplayer on one machine, create a private room and open its invite link in a separate browser profile.

The dev server runs the client and the Cloudflare Worker locally. You don’t need a Cloudflare account to play on localhost.

## Optional Google sign-in

Signing in with Google is optional — guests can play without an account. To enable persistent player stats, match history and daily streaks, copy [.dev.vars.example](.dev.vars.example) to `.dev.vars` locally (or set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `AUTH_SESSION_SECRET` as Worker secrets in production) with `/api/auth/google/callback` as the OAuth redirect URI.

## Working on the game

[GameRoomDO](worker/GameRoomDO.ts) owns one room’s WebSockets, timers and saved state. [The engine](shared/engine.ts) decides whose turn it is, resolves challenges and filters what each player can see. [The bots](shared/bot.ts) play against the same rules.

The [dictionary](shared/dictionary.ts) matches fragments anywhere in a word. The generated list is checked in, so you only need `npm run build:dict` after changing the [word sources or filters](scripts/build-dictionary.mjs).

```sh
npm run typecheck
npm test
npm run build
```

## Host a game

The [Cloudflare configuration](cloudflare.config.ts) deploys the browser assets and the Worker together. It uses SQLite-backed Durable Objects for game rooms and the public lobby list.

```sh
npm run deploy -- --dry-run   # Build and check the deployment without uploading
npx cf auth login             # Sign in to Cloudflare
npm run deploy                # Publish the game
```

To use a different Worker name, update `ghosted-game` in the Worker name and both Durable Object bindings before deploying.

## License

[MIT](LICENSE). The English word lists, fonts, icons and bundled libraries have [separate notices](public/third-party-notices.txt).
