import { test } from "node:test";
import assert from "node:assert/strict";
import { LEVELS, layout, encode, decode, rng } from "../js/layout.js";

const board = {
  target: "sushiro",
  lookalikes: ["kura-sushi", "hama-sushi", "sushiro"],
  decoys: ["lawson", "7-eleven", "starbucks", "sushiro"],
};
const aspect = 1.5;

test("the same seed gives the same board", () => {
  const a = layout({ board, level: "grown", seed: 4821, aspect });
  const b = layout({ board, level: "grown", seed: 4821, aspect });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, layout({ board, level: "grown", seed: 4822, aspect }));
});

for (const [level, L] of Object.entries(LEVELS)) {
  test(`${level}: one target, the right count, all inside, none on the target`, () => {
    for (let seed = 1000; seed < 1040; seed++) {
      const icons = layout({ board, level, seed, aspect });
      const targets = icons.filter((i) => i.target);
      assert.equal(targets.length, 1);
      // Every other copy of the target's icon is a marked impostor, and there are exactly L.impostors.
      const copies = icons.filter((i) => i.id === "sushiro" && !i.target);
      assert.ok(copies.every((i) => i.variant), "an unmarked copy of the target");
      assert.equal(copies.length, L.impostors);
      assert.ok(icons.length >= L.count - 2, `${icons.length} of ${L.count}`);
      const t = targets[0];
      assert.equal(t.variant, undefined);
      for (const i of icons) {
        const r = i.size / 2;
        assert.ok(i.size >= L.size * (1 - L.jitter) - 1e-9 && i.size <= L.size * (1 + L.jitter) + 1e-9, `size ${i.size}`);
        assert.ok(i.x - r >= 0 && i.x + r <= 1, `x ${i.x}`);
        assert.ok((i.y * aspect) - r >= 0 && (i.y * aspect) + r <= aspect, `y ${i.y}`);
        if (!i.target) {
          const d = Math.hypot(i.x - t.x, (i.y - t.y) * aspect);
          assert.ok(d >= ((i.size + t.size) / 2) * L.clear - 1e-9, "decoy closer to the target than the level allows");
        }
        if (!L.rotate) assert.equal(i.rot, 0);
      }
    }
  });
}

test("an area keeps every icon inside its band", () => {
  for (const level of Object.keys(LEVELS)) {
    const icons = layout({ board, level, seed: 3030, aspect, area: { top: 0.3, bottom: 0.9 } });
    for (const i of icons) {
      assert.ok(i.y * aspect - i.size / 2 >= 0.3 * aspect - 1e-9, `above the band: ${i.y}`);
      assert.ok(i.y * aspect + i.size / 2 <= 0.9 * aspect + 1e-9, `below the band: ${i.y}`);
    }
  }
});

test("no area gives the same board as before areas existed", () => {
  assert.deepEqual(layout({ board, level: "kid", seed: 4821, aspect }), layout({ board, level: "kid", seed: 4821, aspect, area: { top: 0, bottom: 1 } }));
});

test("a set without the new fields lays out exactly as with their defaults", () => {
  for (const level of Object.keys(LEVELS)) {
    const plain = layout({ board, level, seed: 4821, aspect });
    const explicit = layout({ board: { ...board, scale: 1, lookalikeShare: 1 }, level, seed: 4821, aspect });
    assert.deepEqual(plain, explicit);
  }
});

test("a set can be bigger, with fewer look-alikes and no impostors", () => {
  const easy = { ...board, scale: 1.6, lookalikeShare: 0.15, variants: [] };
  const icons = layout({ board: easy, level: "expert", seed: 4821, aspect });
  assert.equal(icons.filter((i) => i.variant).length, 0);
  assert.ok(icons.filter((i) => board.lookalikes.includes(i.id) && i.id !== "sushiro").length <= Math.round(LEVELS.expert.lookalikes * 0.15));
  assert.ok(icons[0].size >= LEVELS.expert.size * 1.6 * (1 - LEVELS.expert.jitter) - 1e-9);
  const kid = layout({ board: easy, level: "kid", seed: 4821, aspect });
  assert.equal(kid.filter((i) => board.lookalikes.includes(i.id) && !i.target).length, Math.round(LEVELS.kid.lookalikes * 0.15));
});

test("little has no look-alikes", () => {
  const icons = layout({ board, level: "little", seed: 2024, aspect });
  assert.ok(icons.every((i) => i.target || !board.lookalikes.includes(i.id)));
});

test("links round-trip and bad ones are refused", () => {
  const spec = { board: "sushiro", scene: "street", level: "kid", seed: 4821 };
  assert.deepEqual(decode(encode(spec)), spec);
  assert.equal(decode("#sushiro/street/nope/1"), null);
  assert.equal(decode("#garbage"), null);
  assert.equal(decode(""), null);
});

test("rng stays in [0, 1)", () => {
  const r = rng(7);
  for (let i = 0; i < 1000; i++) {
    const v = r();
    assert.ok(v >= 0 && v < 1);
  }
});
