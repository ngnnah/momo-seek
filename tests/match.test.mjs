import { test } from "node:test";
import assert from "node:assert/strict";
import { roundSeeds, adjusted, roundOutcome, matchStatus, expectedPlayers, newRoomCode, ROOM_CODE, GAVE_UP } from "../js/match.js";
import { decode } from "../js/layout.js";

test("round 1 is the room's own board; the rest are the same on every phone and never repeat", () => {
  for (const base of [1000, 4821, 9999, 123456, 0]) {
    const a = roundSeeds(base, 5);
    assert.deepEqual(a, roundSeeds(base, 5));
    assert.equal(a[0], base);
    assert.equal(new Set(a).size, 5);
    assert.deepEqual(roundSeeds(base, 3), a.slice(0, 3)); // best of 3 is the first three of best of 5
    for (const s of a.slice(1)) assert.ok(s >= 1000 && s <= 9999);
  }
  assert.notDeepEqual(roundSeeds(4821, 3), roundSeeds(4822, 3));
});

test("room codes use the safe alphabet and the rules' pattern", () => {
  for (let i = 0; i < 200; i++) assert.match(newRoomCode(), ROOM_CODE);
});

test("a room link is not mistaken for a board link", () => {
  assert.equal(decode("#room/ABCDE"), null);
});

test("adjusted time adds a cost per miss and per hint; giving up is last", () => {
  assert.equal(adjusted({ ms: 10000, misses: 0, hints: 0 }), 10000);
  assert.equal(adjusted({ ms: 10000, misses: 2, hints: 1 }), 19000);
  assert.equal(adjusted({ ms: GAVE_UP, misses: 0, hints: 0 }), Infinity);
});

test("a round is complete when everyone expected has reported; fastest adjusted time wins", () => {
  const r = { a: { ms: 9000, misses: 0, hints: 0 }, b: { ms: 7000, misses: 2, hints: 0 } };
  assert.deepEqual(roundOutcome(["a", "b", "c"], r).complete, false);
  const o = roundOutcome(["a", "b"], r);
  assert.equal(o.complete, true);
  assert.deepEqual(o.winners, ["a"]); // b's 7000 plus two misses is 11000
});

test("equal adjusted times share the win; all giving up gives no winner", () => {
  const tie = { a: { ms: 9000, misses: 0, hints: 0 }, b: { ms: 7000, misses: 1, hints: 0 } };
  assert.deepEqual(roundOutcome(["a", "b"], tie).winners.sort(), ["a", "b"]);
  const none = { a: { ms: -1, misses: 0, hints: 0 }, b: { ms: -1, misses: 3, hints: 0 } };
  assert.deepEqual(roundOutcome(["a", "b"], none).winners, []);
});

const R = (ms, misses = 0, hints = 0) => ({ ms, misses, hints });

test("best of 3 ends as soon as someone has two wins", () => {
  const pids = ["a", "b"];
  const one = matchStatus(3, [{ a: R(5000), b: R(6000) }], pids);
  assert.equal(one.over, false);
  const two = matchStatus(3, [{ a: R(5000), b: R(6000) }, { a: R(4000), b: R(9000) }], pids);
  assert.equal(two.over, true);
  assert.deepEqual(two.champions, ["a"]);
  assert.deepEqual(two.wins, { a: 2, b: 0 });
});

test("best of 5 needs three wins; a split decides on total time", () => {
  const pids = ["a", "b"];
  const four = [{ a: R(1000), b: R(2000) }, { a: R(2000), b: R(1000) }, { a: R(1000), b: R(2000) }, { a: R(2000), b: R(1000) }];
  assert.equal(matchStatus(5, four, pids).over, false);
  const s = matchStatus(5, [...four, { a: R(1000), b: R(1500) }], pids);
  assert.equal(s.over, true);
  assert.deepEqual(s.champions, ["a"]);
});

test("equal wins after all rounds: lower total adjusted time takes it", () => {
  const pids = ["a", "b", "c"];
  const played = [
    { a: R(1000), b: R(2000), c: R(9000) },
    { a: R(3000), b: R(2000), c: R(9000) },
    { a: R(9000), b: R(8000), c: R(1000) },
  ];
  const s = matchStatus(3, played, pids);
  assert.equal(s.over, true);
  assert.deepEqual(s.wins, { a: 1, b: 1, c: 1 });
  assert.deepEqual(s.champions, ["b"]); // a 13000, b 12000, c 19000
});

test("who must report: online players and anyone who already has", () => {
  const players = { a: { online: true }, b: { online: false }, c: { online: false } };
  assert.deepEqual(expectedPlayers(players, { c: R(1000) }).sort(), ["a", "c"]);
});

import { roundPlan, hintAllowed, HINTS_PER_MATCH } from "../js/match.js";
import { readFileSync } from "node:fs";
const catalog = JSON.parse(readFileSync(new URL("../catalog.json", import.meta.url)));
const setIds = catalog.sets.map((s) => s.id);
const sceneIds = catalog.scenes.map((s) => s.id);

test("the round plan: same on every phone, round 1 is the room's board, no set or place repeats", () => {
  assert.ok(setIds.includes("momo-boss"));
  for (const seed of [1000, 4821, 9999, 77]) {
    for (const [board, scene] of [["sushiro", "street"], ["momo-boss", sceneIds.at(-1)]]) {
      const room = { board, scene, level: "grown", seed };
      const plan = roundPlan(room, 5, setIds, sceneIds);
      assert.deepEqual(plan, roundPlan(room, 5, setIds, sceneIds));
      assert.deepEqual(plan[0], room);
      assert.equal(new Set(plan.map((r) => r.board)).size, 5);
      assert.equal(new Set(plan.map((r) => r.scene)).size, 5);
      assert.equal(new Set(plan.map((r) => r.seed)).size, 5);
      assert.ok(plan.every((r) => r.level === "grown" && setIds.includes(r.board) && sceneIds.includes(r.scene)));
      assert.deepEqual(roundPlan(room, 3, setIds, sceneIds), plan.slice(0, 3));
    }
  }
  assert.notDeepEqual(roundPlan({ board: "sushiro", scene: "street", level: "kid", seed: 1 }, 3, setIds, sceneIds), roundPlan({ board: "sushiro", scene: "street", level: "kid", seed: 2 }, 3, setIds, sceneIds));
});

test("a short catalog starts over rather than failing", () => {
  const plan = roundPlan({ board: "a", scene: "x", level: "kid", seed: 5 }, 5, ["a", "b"], ["x", "y", "z"]);
  assert.equal(plan.length, 5);
  assert.equal(plan[0].board, "a");
});

test("compete mode allows one hint for the whole match", () => {
  assert.equal(HINTS_PER_MATCH, 1);
  assert.equal(hintAllowed(0), true);
  assert.equal(hintAllowed(1), false);
});
