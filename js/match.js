// Pure match logic for playing together: board seeds per round, scoring, who wins.
// No browser and no database in here, so node --test can run it.

export const COUNTDOWN_MS = 3000; // after Start, everyone's clock begins this long after the room's start time
export const MISS_COST = 2000; // each miss adds this to a player's time
export const HINT_COST = 5000; // each hint adds this
export const GAVE_UP = -1; // a result's ms when the player gave up

import { rng } from "./layout.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{5}$/;

export function newRoomCode(rand = Math.random) {
  let s = "";
  for (let i = 0; i < 5; i++) s += ALPHABET[Math.floor(rand() * ALPHABET.length)];
  return s;
}

// The boards of a match: round 1 is the room's own board (the one in the shared link), the rest
// are derived from it, so every phone gets the same sequence and none repeats. Seeds look like
// newSeed()'s: four digits.
export function roundSeeds(base, rounds) {
  const seeds = [base];
  for (let i = 1; i < rounds; i++) {
    let s = (Math.imul((base ^ Math.imul(i, 0x9e3779b1)) >>> 0, 2654435761) >>> 0) % 9000;
    s += 1000;
    while (seeds.includes(s)) s = s >= 9999 ? 1000 : s + 1;
    seeds.push(s);
  }
  return seeds;
}

// In compete mode a player gets one hint for the whole match, always the widest ring.
export const HINTS_PER_MATCH = 1;
export const hintAllowed = (used) => used < HINTS_PER_MATCH;

// Every round of a match: { board, scene, level, seed }. Round 1 is the room's own board (the one
// in the shared link); each later round has a different thing to find and a different place, never
// one already used in the match, and a new seed; the level stays the host's. A fixed shuffle seeded
// by the room's seed, so every phone gets the same rounds. `setIds` and `sceneIds` are the catalog's
// ids in catalog order; if a match has more rounds than ids, the ids start over.
export function roundPlan(room, rounds, setIds, sceneIds) {
  const rand = rng(room.seed + 7);
  const order = (ids, first) => {
    const rest = ids.filter((i) => i !== first);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    const seq = [first, ...rest];
    return (n) => seq[n % seq.length];
  };
  const set = order(setIds, room.board);
  const scene = order(sceneIds, room.scene);
  const seeds = roundSeeds(room.seed, rounds);
  return seeds.map((seed, i) => ({ board: set(i), scene: scene(i), level: room.level, seed }));
}

// A result is { ms, misses, hints }; ms is GAVE_UP when the player gave up.
export function adjusted(r) {
  if (!r || r.ms < 0) return Infinity;
  return r.ms + MISS_COST * r.misses + HINT_COST * r.hints;
}

// One round. `expected` is who must report (the players still in the room); `results` is
// { pid: result } so far. complete: all expected have reported. ranking: best first, those who
// gave up last. winners: everyone sharing the best adjusted time (nobody if all gave up).
export function roundOutcome(expected, results = {}) {
  const ranking = Object.entries(results)
    .map(([pid, r]) => ({ pid, ...r, adj: adjusted(r) }))
    .sort((a, b) => a.adj - b.adj);
  const best = ranking[0]?.adj;
  const winners = best !== undefined && best < Infinity ? ranking.filter((r) => r.adj === best).map((r) => r.pid) : [];
  const complete = expected.length > 0 && expected.every((pid) => results[pid]);
  return { complete, ranking, winners };
}

// The match so far. `rounds` is 3 or 5; `played` is the finished rounds' results, in order, each
// { pid: result }. A player who clinches more than half the rounds wins early. Ties on wins go to
// the lower total adjusted time (a give-up counts two minutes).
export function matchStatus(rounds, played, pids) {
  const wins = Object.fromEntries(pids.map((p) => [p, 0]));
  const total = Object.fromEntries(pids.map((p) => [p, 0]));
  for (const results of played) {
    const { winners } = roundOutcome(Object.keys(results), results);
    for (const w of winners) wins[w] = (wins[w] || 0) + 1;
    for (const p of pids) total[p] += results[p] ? Math.min(adjusted(results[p]), 120000) : 120000;
  }
  const most = Math.max(0, ...Object.values(wins));
  const clinched = most > rounds / 2;
  const over = clinched || played.length >= rounds;
  let champions = [];
  if (over) {
    const top = pids.filter((p) => wins[p] === most);
    const fastest = Math.min(...top.map((p) => total[p]));
    champions = top.filter((p) => total[p] === fastest);
  }
  return { wins, total, over, champions };
}

// Who must report in the current round: the players who are still online, and anyone who has.
export function expectedPlayers(players = {}, results = {}) {
  return Object.keys(players).filter((p) => players[p].online !== false || results[p]);
}
