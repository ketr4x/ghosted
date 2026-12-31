import { describe, expect, it } from "vitest";
import {
  BOT_ROSTER,
  pickBotPersona,
  planBotChallengeDefense,
  planBotTurn,
} from "../shared/bot";
import { getDictionary } from "../shared/dictionary";
import { EngineError, GameEngine } from "../shared/engine";

const dict = getDictionary();

function makeDeterministicRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("DictionaryEngine", () => {
  it("loads encoded full and common dictionaries and checks hasWord with minLength", () => {
    expect(dict.words.length).toBeGreaterThan(50000);
    expect(dict.commonWords.length).toBeGreaterThan(5000);

    expect(dict.hasWord("cat", 4)).toBe(false);
    expect(dict.hasWord("word", 4)).toBe(true);
    expect(dict.hasWord("word", 5)).toBe(false);
    expect(dict.hasWord("ghost", 4)).toBe(true);
    expect(dict.hasWord("ghost", 5)).toBe(true);
    expect(dict.hasWord("zzzzz", 4)).toBe(false);
  });

  it("computes fragment stats, explorer words, and 52 next-move analyses", () => {
    const ghoStats = dict.getFragmentStats("gho", 4, 5);
    expect(ghoStats.count).toBeGreaterThan(0);
    expect(ghoStats.sampleWords.length).toBeGreaterThan(0);
    expect(ghoStats.sampleWords.every((w) => w.includes("gho") && w.length >= 4)).toBe(true);

    const deadStats = dict.getFragmentStats("qzx", 4, 5);
    expect(deadStats.count).toBe(0);
    expect(deadStats.sampleWords).toEqual([]);

    const explorer = dict.getExplorerWords("gho", 4, 16);
    expect(explorer.totalCount).toBe(ghoStats.count);
    expect(explorer.words.length).toBeGreaterThan(0);
    expect(explorer.words.length).toBeLessThanOrEqual(16);
    expect(explorer.words.some((w) => w.isCommon)).toBe(true);

    const moves = dict.analyzeNextMoves("ghos", 4);
    expect(moves.length).toBe(52);
    const rightT = moves.find((m) => m.side === "right" && m.letter === "t");
    expect(rightT).toBeDefined();
    expect(rightT?.nextFragment).toBe("ghost");
    expect(rightT?.completesWord).toBe(true);
  });

  it("validates challenge words accurately", () => {
    expect(dict.validateChallengeWord("gho", "gho", 4)).toEqual({
      valid: false,
      reason: "too_short",
    });
    expect(dict.validateChallengeWord("apple", "gho", 4)).toEqual({
      valid: false,
      reason: "missing_fragment",
    });
    expect(dict.validateChallengeWord("ghozzz", "gho", 4)).toEqual({
      valid: false,
      reason: "not_in_dictionary",
    });
    expect(dict.validateChallengeWord("GHOST!", "gho", 4)).toEqual({
      valid: true,
      normalized: "ghost",
    });
  });
});

describe("GameEngine core rules & bluffing", () => {
  it("immediately assigns a strike and transitions to round_result upon completing a 4+ letter word", () => {
    const now = 1_700_000_000_000;
    const engine = new GameEngine("ABCD2", dict, { strikeWord: "GHO", minWordLength: 4 }, now);
    const { player: p1 } = engine.addOrReconnectPlayer({ name: "Alice", now });
    const { player: p2 } = engine.addOrReconnectPlayer({ name: "Bob", now });
    expect(p1.isHost).toBe(true);
    expect(p2.isHost).toBe(false);

    engine.startGame(p1.id, now, makeDeterministicRng(1));
    expect(engine.phase).toBe("playing");

    // Play g -> h -> o -> s -> t (completing "ghost") or play 4-letter word "play"
    const letters: Array<{ side: "left" | "right"; ch: string }> = [
      { side: "right", ch: "p" },
      { side: "right", ch: "l" },
      { side: "right", ch: "a" },
      { side: "right", ch: "y" },
    ];

    let lastMover = "";
    let finalRes;
    for (let i = 0; i < letters.length; i++) {
      lastMover = engine.activePlayerId!;
      finalRes = engine.submitLetter(lastMover, letters[i].side, letters[i].ch, now + i * 500);
    }

    expect(finalRes?.resolved).toBeDefined();
    expect(engine.phase).toBe("round_result");
    expect(engine.roundResult?.reason).toBe("completed_word");
    expect(engine.roundResult?.triggerWord).toBe("play");
    expect(engine.roundResult?.strikePlayerId).toBe(lastMover);
    expect(engine.roundResult?.strikeLetterEarned).toBe("G");
    expect(engine.roundResult?.newStrikeCount).toBe(1);
    expect(engine.roundResult?.replay.length).toBe(4);
    expect(engine.roundResult?.explorerWords.length).toBeGreaterThan(0);

    const loser = engine.getPlayer(lastMover)!;
    expect(loser.strikes).toBe(1);
    expect(loser.stats.wordsCompleted).toBe(1);
  });

  it("does NOT auto-fail on a 0-match bluff, allows challenge theater, rejects invalid words without ending timer, and resolves proof/fold/timeout", () => {
    const now = 1_700_000_000_000;
    const engine = new GameEngine("BLUF1", dict, { strikeWord: "GHOST", minWordLength: 4 }, now);
    const { player: p1 } = engine.addOrReconnectPlayer({ name: "Maya", now });
    engine.addOrReconnectPlayer({ name: "Liam", now });
    engine.addOrReconnectPlayer({ name: "Zoe", now });

    engine.startGame(p1.id, now, makeDeterministicRng(7));

    // Turn 1: 'q' (has valid continuations)
    const first = engine.activePlayerId!;
    const r1 = engine.submitLetter(first, "right", "q", now + 100);
    expect(r1.resolved).toBeUndefined();
    expect(engine.phase).toBe("playing");

    // Turn 2: 'x' -> "qx" (0 valid English words!) Must NOT auto-fail!
    const bluffer = engine.activePlayerId!;
    const r2 = engine.submitLetter(bluffer, "right", "x", now + 200);
    expect(r2.resolved).toBeUndefined();
    expect(engine.phase).toBe("playing");
    expect(engine.fragment).toBe("qx");
    expect(r2.move.matchingWordCount).toBe(0);
    expect(r2.move.wasBluffStart).toBe(true);

    // Turn 3: Next player challenges!
    const challenger = engine.activePlayerId!;
    const challenge = engine.triggerChallenge(challenger, now + 300);
    expect(engine.phase).toBe("challenge");
    expect(challenge.challengerId).toBe(challenger);
    expect(challenge.accusedId).toBe(bluffer);
    expect(challenge.fragment).toBe("qx");

    // Live typing sanitization
    const typed = engine.setChallengeTyping(bluffer, "QX-123!abc");
    expect(typed).toBe("qxabc");
    expect(engine.challenge?.typedText).toBe("qxabc");

    // Invalid submissions do NOT end the challenge!
    const rejShort = engine.submitChallengeWord(bluffer, "qx", now + 400);
    expect(rejShort).toEqual({ accepted: false, reason: "too_short" });
    expect(engine.phase).toBe("challenge");
    expect(engine.challenge?.lastRejection?.reason).toBe("too_short");

    const rejMissing = engine.submitChallengeWord(bluffer, "ghost", now + 500);
    expect(rejMissing).toEqual({ accepted: false, reason: "missing_fragment" });
    expect(engine.phase).toBe("challenge");

    const rejDict = engine.submitChallengeWord(bluffer, "qxing", now + 600);
    expect(rejDict).toEqual({ accepted: false, reason: "not_in_dictionary" });
    expect(engine.phase).toBe("challenge");

    // Accused folds -> accused takes strike, explorerFragment falls back to last valid fragment ("q")!
    const folded = engine.foldChallenge(bluffer, now + 700);
    expect(engine.phase).toBe("round_result");
    expect(folded.result.reason).toBe("challenge_bluff_folded");
    expect(folded.result.strikePlayerId).toBe(bluffer);
    expect(folded.result.explorerFragment).toBe("q");
    expect(folded.result.explorerWords.length).toBeGreaterThan(0);

    // Next round: test challenge_proven_real (accused proves real word -> challenger takes strike)
    engine.advanceToNextRound(now + 9000);
    expect(engine.phase).toBe("playing");
    const m1 = engine.activePlayerId!;
    engine.submitLetter(m1, "right", "g", now + 9100);
    const m2 = engine.activePlayerId!;
    engine.submitLetter(m2, "right", "h", now + 9200);
    const m3 = engine.activePlayerId!;
    engine.submitLetter(m3, "right", "o", now + 9300);

    const wrongChallenger = engine.activePlayerId!;
    engine.triggerChallenge(wrongChallenger, now + 9400);
    const proof = engine.submitChallengeWord(m3, "ghost", now + 9800);
    expect(proof.accepted).toBe(true);
    expect(proof.normalized).toBe("ghost");
    expect(engine.phase).toBe("round_result");
    expect(engine.roundResult?.reason).toBe("challenge_proven_real");
    expect(engine.roundResult?.strikePlayerId).toBe(wrongChallenger);
    expect(engine.getPlayer(m3)?.stats.challengesWon).toBe(1);
    expect(engine.getPlayer(wrongChallenger)?.stats.challengesLost).toBe(1);

    // Next round: test challenge timeout & bluffsSurvived
    engine.advanceToNextRound(now + 18000);
    const t1 = engine.activePlayerId!;
    engine.submitLetter(t1, "right", "q", now + 18100);
    const t2 = engine.activePlayerId!;
    engine.submitLetter(t2, "right", "z", now + 18200); // 0 matches
    const t3 = engine.activePlayerId!;
    // t3 does NOT challenge t2, instead plays another letter -> t2 gets bluffsSurvived++!
    engine.submitLetter(t3, "right", "x", now + 18300);
    expect(engine.getPlayer(t2)?.stats.bluffsSurvived).toBe(1);

    // Next player challenges t3, then clock expires -> t3 takes strike
    const t4 = engine.activePlayerId!;
    engine.triggerChallenge(t4, now + 18400);
    const timedOut = engine.handleChallengeTimeout(now + 27000);
    expect(timedOut?.result.reason).toBe("challenge_bluff_caught");
    expect(timedOut?.result.strikePlayerId).toBe(t3);
  });

  it("strictly hides spectralIntel and move counts from alive players while exposing live intel to ghosts and spectators", () => {
    const now = 1_700_000_000_000;
    const engine = new GameEngine("SPEC1", dict, { strikeWord: "GHO", minWordLength: 4 }, now);
    const { player: p1 } = engine.addOrReconnectPlayer({ name: "AliveA", now });
    const { player: p2 } = engine.addOrReconnectPlayer({ name: "AliveB", now });
    const { player: p3 } = engine.addOrReconnectPlayer({ name: "FutureGhost", now });
    const { player: spec } = engine.addOrReconnectPlayer({
      name: "Watcher",
      asSpectator: true,
      now,
    });

    expect(spec.role).toBe("spectator");
    expect(spec.status).toBe("spectating");

    engine.startGame(p1.id, now, makeDeterministicRng(3));

    // Eliminate p3 via 3 turn timeouts so p3 becomes a Ghost while p1 & p2 are still alive!
    let guard = 0;
    while (engine.getPlayer(p3.id)?.status !== "ghost" && guard < 30) {
      guard++;
      if (engine.phase === "round_result") {
        engine.advanceToNextRound(now + guard * 10000);
      }
      if (engine.activePlayerId === p3.id) {
        engine.handleTurnTimeout(now + guard * 10000 + 6500);
      } else {
        engine.submitLetter(engine.activePlayerId!, "right", "a", now + guard * 10000 + 500);
        if (engine.phase === "playing" && engine.activePlayerId !== p3.id) {
          // keep advancing until p3 is up
          engine.submitLetter(engine.activePlayerId!, "right", "b", now + guard * 10000 + 800);
        }
      }
    }

    expect(engine.getPlayer(p3.id)?.status).toBe("ghost");
    expect(engine.getPlayer(p1.id)?.status).toBe("alive");
    expect(engine.getPlayer(p2.id)?.status).toBe("alive");

    if (engine.phase === "round_result") {
      engine.advanceToNextRound(now + 400_000);
    }
    expect(engine.phase).toBe("playing");

    // Play 'q' then 'x' (dead end)
    const first = engine.activePlayerId!;
    engine.submitLetter(first, "right", "q", now + 401_000);
    const second = engine.activePlayerId!;
    engine.submitLetter(second, "right", "x", now + 402_000);

    // Check snapshots during `playing`
    for (const aliveId of [p1.id, p2.id]) {
      const snap = engine.getSnapshotFor(aliveId, now + 402_100);
      expect(snap.spectralIntel).toBeNull();
      expect(snap.currentMoves.length).toBe(2);
      for (const m of snap.currentMoves) {
        expect(m.matchingWordCount).toBeUndefined();
        expect(m.wasBluffStart).toBeUndefined();
      }
    }

    // Check snapshots for ghost and spectator during `playing`
    for (const spectralId of [p3.id, spec.id]) {
      const snap = engine.getSnapshotFor(spectralId, now + 402_100);
      expect(snap.spectralIntel).not.toBeNull();
      expect(snap.spectralIntel?.fragment).toBe("qx");
      expect(snap.spectralIntel?.matchingWordCount).toBe(0);
      expect(snap.spectralIntel?.isDeadEnd).toBe(true);
      expect(snap.spectralIntel?.historyCounts.length).toBe(2);
      expect(snap.spectralIntel?.historyCounts[0]).toBeGreaterThan(0);
      expect(snap.spectralIntel?.historyCounts[1]).toBe(0);
      expect(snap.currentMoves[1].wasBluffStart).toBe(true);
    }

    // Trigger challenge and verify security rule STILL holds during `challenge`
    engine.triggerChallenge(engine.activePlayerId!, now + 402_500);
    expect(engine.phase).toBe("challenge");
    expect(engine.getSnapshotFor(p1.id, now + 402_600).spectralIntel).toBeNull();
    expect(engine.getSnapshotFor(p2.id, now + 402_600).spectralIntel).toBeNull();
    expect(engine.getSnapshotFor(p3.id, now + 402_600).spectralIntel?.isDeadEnd).toBe(true);
    expect(engine.getSnapshotFor(spec.id, now + 402_600).spectralIntel?.isDeadEnd).toBe(true);

    // Ghost emotes: forbidden for alive players, allowed + rate-limited for ghosts & spectators
    expect(() => engine.createGhostEmote(p1.id, "💀", now + 403_000)).toThrow(EngineError);
    const emote = engine.createGhostEmote(p3.id, "💀", now + 403_000);
    expect(emote.emoji).toBe("💀");
    expect(emote.label).toBe("BLUFF!");
    expect(() => engine.createGhostEmote(p3.id, "👻", now + 403_500)).toThrow(EngineError);
    const secondEmote = engine.createGhostEmote(p3.id, "👻", now + 404_500);
    expect(secondEmote.emoji).toBe("👻");
  });

  it("enforces custom rules (GHOST, minWordLength 5), serialization/hydration, host transfer, and playAgain", () => {
    const now = 1_700_000_000_000;
    const engine = new GameEngine("CUST5", dict, {}, now);
    const { player: host } = engine.addOrReconnectPlayer({ name: "Host", now });
    const { player: p2 } = engine.addOrReconnectPlayer({ name: "Guest", now });

    engine.updateRules(
      host.id,
      { strikeWord: "GHOST", minWordLength: 5, turnSeconds: 8, challengeSeconds: 10 },
      now
    );
    expect(engine.rules.strikeWord).toBe("GHOST");
    expect(engine.rules.minWordLength).toBe(5);

    engine.startGame(host.id, now, makeDeterministicRng(99));

    // Playing a 4-letter word "play" must NOT trigger completion when minWordLength is 5!
    for (const ch of ["p", "l", "a", "y"]) {
      const res = engine.submitLetter(engine.activePlayerId!, "right", ch, now + 100);
      expect(res.resolved).toBeUndefined();
    }
    expect(engine.phase).toBe("playing");
    expect(engine.fragment).toBe("play");

    // Adding 's' completes 5-letter word "plays" -> strike!
    const completed = engine.submitLetter(engine.activePlayerId!, "right", "s", now + 200);
    expect(completed.resolved).toBeDefined();
    expect(completed.resolved?.result.triggerWord).toBe("plays");
    expect(completed.resolved?.result.maxStrikes).toBe(5);

    // Serialize + hydrate roundtrip
    const saved = engine.serialize();
    const hydrated = GameEngine.hydrate(saved, dict);
    expect(hydrated.phase).toBe(engine.phase);
    expect(hydrated.rules).toEqual(engine.rules);
    expect(hydrated.fragment).toBe("plays");
    expect(hydrated.roundResult?.triggerWord).toBe("plays");

    // Host transfer on disconnect
    const disc = hydrated.disconnectPlayer(host.id, now + 500, false);
    expect(disc.hostTransferredTo).toBe(p2.id);
    expect(hydrated.getPlayer(p2.id)?.isHost).toBe(true);
    expect(hydrated.getPlayer(host.id)?.connected).toBe(false);

    // Reconnect host
    hydrated.addOrReconnectPlayer({ name: "Host", playerId: host.id, now: now + 600 });
    expect(hydrated.getPlayer(host.id)?.connected).toBe(true);

    // Drive p2 to 5 strikes -> Ghost & game_over
    let step = 0;
    while (hydrated.phase !== "game_over" && step < 40) {
      step++;
      if (hydrated.phase === "round_result") {
        hydrated.advanceToNextRound(now + 1000 + step * 5000);
      }
      hydrated.handleTurnTimeout(now + 1000 + step * 5000 + 8000);
    }

    expect(hydrated.phase).toBe("game_over");
    expect(hydrated.winnerId).not.toBeNull();

    // New host (p2) restarts match cleanly
    hydrated.playAgain(p2.id, now + 500_000, makeDeterministicRng(12));
    expect(hydrated.phase).toBe("playing");
    expect(hydrated.roundNumber).toBe(1);
    expect(hydrated.players.every((p) => p.strikes === 0 && p.status === "alive")).toBe(true);
  });
});

describe("AI Bots & Full Simulated Match", () => {
  it("keeps the chosen bot style when all its names are already in use", () => {
    const picked = pickBotPersona(["vex", "ECHO", "VEX2"], "bluffer", () => 0);
    expect(picked.personality).toBe("bluffer");
    expect(picked.name).toBe("VEX3");
  });

  it("has 8 distinct personas and produces valid turn plans and challenge defenses", () => {
    expect(BOT_ROSTER.length).toBe(8);
    const picked = pickBotPersona(["VEX", "NYX"], "shark");
    expect(picked.personality).toBe("shark");
    expect(picked.name).toBe("ZED");

    const rng = makeDeterministicRng(2026);
    const openerPlan = planBotTurn(dict, "", 4, "tactician", false, 6, rng);
    expect(openerPlan.action).toBe("play");
    if (openerPlan.action === "play") {
      expect(openerPlan.letter).toMatch(/^[a-z]$/);
      expect(openerPlan.tells.length).toBeGreaterThanOrEqual(1);
      expect(openerPlan.tells.length).toBeLessThanOrEqual(3);
    }

    // Valid defense
    const defenseReal = planBotChallengeDefense(dict, "gho", 4, 8, rng);
    expect(defenseReal.hasWord).toBe(true);
    expect(defenseReal.submitWord).toBeDefined();
    expect(dict.validateChallengeWord(defenseReal.submitWord!, "gho", 4).valid).toBe(true);
    expect(defenseReal.submitAtMs!).toBeLessThanOrEqual((8 - 1.5) * 1000);
    expect(defenseReal.steps.length).toBeGreaterThan(0);

    // Impossible bluff defense
    const defenseBluff = planBotChallengeDefense(dict, "qzx", 4, 8, rng);
    expect(defenseBluff.hasWord).toBe(false);
    expect(defenseBluff.submitWord).toBeUndefined();
    expect(defenseBluff.steps.length).toBeGreaterThan(0);
  });

  it("runs a full 4-bot match from Round 1 cleanly to game_over", () => {
    const rng = makeDeterministicRng(1337);
    let now = 1_700_000_000_000;
    const engine = new GameEngine("BOTS4", dict, { strikeWord: "GHO", minWordLength: 4 }, now);

    // Add a temporary human host to start, or make host spectator + 4 bots!
    const { player: hostSpec } = engine.addOrReconnectPlayer({
      name: "SpectatorHost",
      asSpectator: true,
      now,
    });
    engine.addBot(hostSpec.id, "bluffer", now);
    engine.addBot(hostSpec.id, "shark", now);
    engine.addBot(hostSpec.id, "chaos", now);
    engine.addBot(hostSpec.id, "tactician", now);

    engine.startGame(hostSpec.id, now, rng);
    expect(engine.phase).toBe("playing");

    let safetyCounter = 0;
    while (engine.phase !== "game_over" && safetyCounter < 400) {
      safetyCounter++;
      now += 1000;

      if (engine.phase === "round_result") {
        engine.advanceToNextRound(now);
        continue;
      }

      if (engine.phase === "playing") {
        const bot = engine.getPlayer(engine.activePlayerId)!;
        expect(bot.isBot).toBe(true);

        const canChallenge =
          engine.fragment.length >= 1 &&
          engine.lastMoverId !== null &&
          engine.lastMoverId !== bot.id;

        const plan = planBotTurn(
          dict,
          engine.fragment,
          engine.rules.minWordLength,
          bot.botPersonality ?? "tactician",
          canChallenge,
          engine.rules.turnSeconds,
          rng
        );

        for (const tell of plan.tells) {
          engine.setCursorTell(bot.id, tell.side, tell.letter, now + tell.delayMs);
        }

        if (plan.action === "challenge") {
          engine.triggerChallenge(bot.id, now + plan.executeDelayMs);
        } else {
          engine.submitLetter(bot.id, plan.side, plan.letter, now + plan.executeDelayMs);
        }
        continue;
      }

      if (engine.phase === "challenge" && engine.challenge) {
        const accused = engine.getPlayer(engine.challenge.accusedId)!;
        const defense = planBotChallengeDefense(
          dict,
          engine.challenge.fragment,
          engine.rules.minWordLength,
          engine.rules.challengeSeconds,
          rng
        );

        for (const step of defense.steps) {
          engine.setChallengeTyping(accused.id, step.typedText);
        }

        if (defense.rejectedAttempts) {
          for (const attempt of defense.rejectedAttempts) {
            if (engine.phase === "challenge") {
              engine.submitChallengeWord(accused.id, attempt.word, now + attempt.delayMs);
            }
          }
        }

        if (engine.phase === "challenge") {
          if (defense.hasWord && defense.submitWord) {
            const res = engine.submitChallengeWord(
              accused.id,
              defense.submitWord,
              now + (defense.submitAtMs ?? 3000)
            );
            expect(res.accepted).toBe(true);
          } else if (defense.foldAtMs !== undefined) {
            engine.foldChallenge(accused.id, now + defense.foldAtMs);
          } else {
            engine.handleChallengeTimeout(now + engine.rules.challengeSeconds * 1000 + 50);
          }
        }
      }
    }

    expect(engine.phase).toBe("game_over");
    expect(engine.winnerId).not.toBeNull();
    const alive = engine.players.filter((p) => p.role === "player" && p.status === "alive");
    const ghosts = engine.players.filter((p) => p.role === "player" && p.status === "ghost");
    expect(alive.length).toBe(1);
    expect(ghosts.length).toBe(3);
    expect(alive[0].id).toBe(engine.winnerId);
    expect(engine.roundResult).not.toBeNull();
  });
});

describe("Room lifecycle", () => {
  function room() {
    const engine = new GameEngine("ABCD5", dict);
    const { player: host } = engine.addOrReconnectPlayer({ name: "Host" });
    const { player: guest } = engine.addOrReconnectPlayer({ name: "Guest" });
    const { player: fan } = engine.addOrReconnectPlayer({ name: "Fan", asSpectator: true });
    engine.startGame(host.id, 1000, () => 0.9);
    return { engine, host, guest, fan };
  }

  it("resolves expired turns and challenges once, even before an alarm fires", () => {
    const { engine, host, guest } = room();
    expect(engine.resolveExpiredTurn(6999)).toBeNull();
    expect(engine.resolveExpiredTurn(7000)?.result.strikePlayerId).toBe(host.id);
    expect(engine.resolveExpiredTurn(7001)).toBeNull();
    engine.advanceToNextRound(16000);
    engine.submitLetter(guest.id, "right", "a", 16010);
    const challenge = engine.triggerChallenge(host.id, 16100);
    expect(engine.resolveExpiredTurn(challenge.deadlineAt - 1)).toBeNull();
    expect(engine.resolveExpiredTurn(challenge.deadlineAt)?.result.strikePlayerId).toBe(guest.id);
    expect(engine.resolveExpiredTurn(challenge.deadlineAt + 1)).toBeNull();
  });

  it("lets the host reopen a finished room with its rules and connected players", () => {
    const { engine, host, guest, fan } = room();
    expect(() => engine.returnToLobby(host.id)).toThrow(EngineError);
    host.strikes = 2;
    engine.submitLetter(host.id, "right", "q");
    engine.triggerChallenge(guest.id);
    engine.foldChallenge(host.id);
    expect(engine.phase).toBe("game_over");
    expect(() => engine.returnToLobby(fan.id)).toThrow(EngineError);
    engine.disconnectPlayer(guest.id);
    expect(() => engine.playAgain(host.id)).toThrow(EngineError);
    expect(engine.winnerId).toBe(guest.id);
    engine.returnToLobby(host.id);
    expect(engine.getSnapshotFor(host.id)).toMatchObject({
      phase: "lobby", roundNumber: 0, fragment: "", currentMoves: [], turnOrder: [],
      roundResult: null, winnerId: null, lastMoverId: null, challenge: null,
    });
    expect(engine.getPlayer(guest.id)).toBeUndefined();
    expect(host).toMatchObject({ status: "alive", strikes: 0, isHost: true });
    expect(fan.status).toBe("spectating");
    engine.toggleRole(fan.id, "player");
    engine.startGame(host.id);
    expect(engine.turnOrder).toContain(fan.id);
  });

  it("leaves disconnected seats out of an immediate rematch", () => {
    const { engine, host, guest, fan } = room();
    host.strikes = 2;
    engine.handleTurnTimeout(7000);
    engine.returnToLobby(host.id);
    engine.toggleRole(fan.id, "player");
    engine.addBot(host.id);
    engine.startGame(host.id);
    engine.disconnectPlayer(guest.id);
    engine.disconnectPlayer(fan.id);
    for (let i = 0; i < 12 && engine.phase !== "game_over"; i++) {
      engine.handleTurnTimeout();
      if (engine.phase === "round_result") engine.advanceToNextRound();
    }
    engine.playAgain(host.id);
    expect(engine.turnOrder).toHaveLength(2);
    expect(engine.turnOrder).toContain(host.id);
    expect(engine.turnOrder).not.toContain(guest.id);
    expect(engine.turnOrder).not.toContain(fan.id);
  });
});

describe("Practice examples", () => {
  it.each([
    ["tran", "transit", "rant"],
    ["racet", "racetrack", "trace"],
  ])("has a safe move for %s", (safe, proof, strike) => {
    expect(dict.hasWord(safe, safe.length)).toBe(false);
    expect(dict.validateChallengeWord(proof, safe, safe.length).valid).toBe(true);
    expect(dict.hasWord(strike, strike.length)).toBe(true);
  });
});
