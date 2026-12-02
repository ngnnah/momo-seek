import { test } from "node:test";
import assert from "node:assert/strict";
import { DAY, gameStatus, listGames } from "../js/games.js";
import { defaultPlay, isFun, hostLevels, roundLevels, roundLevel, rampLevels, funRound, GAVE_UP } from "../js/match.js";

const NOW = 10 * DAY;
const g = (over = {}) => ({ created: NOW - 1000, mode: "together", status: "active", board: { board: "sushiro", scene: "street", level: "kid", seed: 1 }, host: "h", ...over });

test("a game's status is what it says, except an active one over a day old counts as cancelled", () => {
  assert.equal(gameStatus(g(), NOW), "active");
  assert.equal(gameStatus(g({ status: "completed" }), NOW), "completed");
  assert.equal(gameStatus(g({ status: "cancelled" }), NOW), "cancelled");
  assert.equal(gameStatus(g({ created: NOW - DAY - 1 }), NOW), "cancelled");
  assert.equal(gameStatus(g({ created: NOW - DAY + 1000 }), NOW), "active");
  assert.equal(gameStatus(g({ created: NOW - 5 * DAY, status: "completed" }), NOW), "completed");
  assert.equal(gameStatus(null, NOW), "gone");
});

test("the list: active together games to join first, the rest newest first, at most 30", () => {
  const map = {
    "a-one": g({ created: NOW - 5000, status: "completed", winner: "Mia" }),
    "b-two": g({ created: NOW - 4000 }),
    "c-three": g({ created: NOW - 3000, mode: "solo", status: "active" }),
    "d-four": g({ created: NOW - 2000, status: "cancelled" }),
    "e-five": g({ created: NOW - 2 * DAY }), // sat active over a day: cancelled
  };
  const { open, recent } = listGames(map, NOW);
  assert.deepEqual(open.map((x) => x.name), ["b-two"]);
  assert.deepEqual(recent.map((x) => x.name), ["d-four", "c-three", "a-one", "e-five"]);
  assert.equal(recent.at(-1).state, "cancelled");
  const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`x-n${i}`, g({ created: NOW - i })]));
  const l = listGames(many, NOW);
  assert.equal(l.open.length + l.recent.length, 30);
  assert.deepEqual(listGames(null, NOW), { open: [], recent: [] });
});

test("easier levels start as just for fun, harder ones as compete", () => {
  assert.equal(defaultPlay("little"), "fun");
  assert.equal(defaultPlay("kid"), "fun");
  assert.equal(defaultPlay("grown"), "compete");
  assert.equal(defaultPlay("expert"), "compete");
  assert.ok(isFun({ play: "fun" }) && !isFun({ play: "compete" }) && !isFun(null));
});

test("levels by round: the host's, filled forward; in a fun game each player may override", () => {
  const game = { rounds: 3, play: "compete", board: { level: "kid" }, levels: { 1: "little", 3: "grown" }, players: { p1: { levels: { 2: "expert" } } } };
  assert.deepEqual(hostLevels(game), ["little", "little", "grown"]); // round 2 follows round 1
  assert.deepEqual(roundLevels(game, "p1"), ["little", "little", "grown"]); // compete ignores a player's own
  const fun = { ...game, play: "fun" };
  assert.deepEqual(roundLevels(fun, "p1"), ["little", "expert", "grown"]);
  assert.deepEqual(roundLevels(fun, "p2"), ["little", "little", "grown"]);
  assert.equal(roundLevel(fun, "p1", 2), "expert");
  // no levels set: every round is the game's level
  assert.deepEqual(hostLevels({ rounds: 5, board: { level: "kid" } }), Array(5).fill("kid"));
  // best of 3 to 5 keeps the levels set and fills new rounds with the last one
  assert.deepEqual(hostLevels({ ...game, rounds: 5 }), ["little", "little", "grown", "grown", "grown"]);
});

test("Ramp up goes from easiest to hardest", () => {
  assert.deepEqual(rampLevels(3), ["little", "kid", "grown"]);
  assert.deepEqual(rampLevels(5), ["little", "kid", "kid", "grown", "expert"]);
});

test("a fun round: who found it, who gave up, who is looking; done when all have reported; no ranking", () => {
  const r = funRound(["a", "b", "c"], { a: { ms: 5000 }, b: { ms: GAVE_UP } });
  assert.deepEqual(r.found, ["a"]);
  assert.deepEqual(r.gaveUp, ["b"]);
  assert.deepEqual(r.looking, ["c"]);
  assert.equal(r.complete, false);
  assert.equal(funRound(["a", "b"], { a: { ms: 1 }, b: { ms: GAVE_UP } }).complete, true);
  assert.equal("winners" in r || "ranking" in r, false);
});
