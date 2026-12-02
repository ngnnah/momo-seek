// Catalog-driven: every set and scene in catalog.json is covered as soon as it is added.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { LEVELS, layout } from "../js/layout.js";

const { sets, scenes } = JSON.parse(readFileSync(new URL("../catalog.json", import.meta.url)));
const dupes = (ids) => ids.filter((id, i) => ids.indexOf(id) !== i);

test("set ids and scene ids are unique", () => {
  assert.deepEqual(dupes(sets.map((s) => s.id)), []);
  assert.deepEqual(dupes(scenes.map((s) => s.id)), []);
});

test("every icon and scene picture a set or scene names exists", () => {
  const missing = [];
  for (const t of sets) for (const id of [t.target, ...t.lookalikes, ...t.decoys]) if (!existsSync(new URL(`../icons/${id}.png`, import.meta.url))) missing.push(`icons/${id}.png`);
  for (const s of scenes) for (const p of s.parts || [s.id]) if (!existsSync(new URL(`../scenes/${p}.webp`, import.meta.url))) missing.push(`scenes/${p}.webp`);
  assert.deepEqual(missing, []);
});

test("no set lists its target as a decoy or look-alike, or repeats an icon", () => {
  for (const t of sets) {
    assert.ok(!t.decoys.includes(t.target), `${t.id}: target among decoys`);
    assert.ok(!t.lookalikes.includes(t.target), `${t.id}: target among look-alikes`);
    assert.deepEqual(dupes(t.decoys), [], `${t.id}: repeated decoys`);
    assert.deepEqual(dupes(t.lookalikes), [], `${t.id}: repeated look-alikes`);
    assert.ok(t.title && t.decoys.length + t.lookalikes.length > 0, `${t.id}: needs a title and something to hide among`);
  }
});

test("scenes with an area keep top < bottom inside 0..1", () => {
  for (const s of scenes) {
    const { top = 0, bottom = 1 } = s.area || {};
    assert.ok(0 <= top && top < bottom && bottom <= 1, s.id);
  }
});

for (const t of sets) {
  for (const [level, L] of Object.entries(LEVELS)) {
    test(`${t.id} / ${level}: deterministic, one target, inside the area, clear of the target`, () => {
      for (const scene of scenes) {
        const aspect = scene.parts ? scene.parts.length * 1.5 : 1.5;
        const area = scene.area || {};
        for (const seed of [1000, 4821, 9999]) {
          const a = layout({ board: t, level, seed, aspect, area });
          assert.deepEqual(a, layout({ board: t, level, seed, aspect, area }), "same seed, different board");
          assert.equal(a.filter((i) => i.target).length, 1);
          assert.ok(a[0].target && a[0].id === t.target);
          assert.ok(a.length >= L.count - 2 && a.length <= L.count, `${a.length} icons, level wants ${L.count}`);
          const lo = area.top ?? 0;
          const hi = area.bottom ?? 1;
          for (const i of a) {
            assert.ok(i.x >= 0 && i.x <= 1 && i.y >= lo - 1e-9 && i.y <= hi + 1e-9, `${i.id} at ${i.x},${i.y} outside the area`);
            assert.ok(t.decoys.includes(i.id) || t.lookalikes.includes(i.id) || i.id === t.target, `${i.id} isn't in the set`);
          }
          const tg = a[0];
          for (const i of a.slice(1)) {
            const d = Math.hypot(i.x - tg.x, (i.y - tg.y) * aspect);
            assert.ok(d >= ((i.size + tg.size) / 2) * L.clear * 0.999, `${i.id} too close to the target on ${scene.id}`);
          }
        }
      }
    });
  }
}
