import { test } from "node:test";
import assert from "node:assert/strict";
import { ADJECTIVES, NOUNS, GAME_NAME, newGameName, displayName, parseGameName } from "../js/names.js";

test("the word lists are a few hundred each, unique, and fit the database rule", () => {
  for (const list of [ADJECTIVES, NOUNS]) {
    assert.ok(list.length >= 200, `only ${list.length} words`);
    assert.equal(new Set(list).size, list.length);
    for (const w of list) assert.match(w, /^[a-z]{2,12}$/);
  }
});

test("no scary or violent words", () => {
  const bad = ["demon", "assassin", "wicked", "kill", "dead", "death", "blood", "gun", "knife", "sword", "evil", "ghost", "skull", "poison", "bomb", "war", "fight", "angry", "scary", "monster", "witch", "zombie"];
  for (const w of [...ADJECTIVES, ...NOUNS]) assert.ok(!bad.includes(w), w);
});

test("a new name is adjective-noun, matches the rules' pattern, and varies", () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const n = newGameName();
    assert.match(n, GAME_NAME);
    assert.equal(parseGameName(n), n);
    seen.add(n);
  }
  assert.ok(seen.size > 250);
  assert.equal(newGameName(() => 0), `${ADJECTIVES[0]}-${NOUNS[0]}`);
});

test("a name is shown in capitals with a space", () => {
  assert.equal(displayName("happy-peach"), "HAPPY PEACH");
});

test("typed names: any case, spaces or hyphens, a pasted link", () => {
  for (const t of ["happy-peach", "HAPPY PEACH", "  Happy   Peach ", "happy_peach", "Happy-Peach", "https://x.github.io/momo-seek/#g/happy-peach"]) assert.equal(parseGameName(t), "happy-peach", t);
});

test("typed names that are not games are refused", () => {
  for (const t of ["", "  ", "happy", "peach happy", "happy peach pie", "happy purple-elephant-xyz", "xyzzy plugh", "happy plugh", "4821", null, undefined]) assert.equal(parseGameName(t), null, String(t));
});
