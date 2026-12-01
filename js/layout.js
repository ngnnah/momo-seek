// Pure board logic: the same (board, level, seed) always gives the same board,
// so every phone on a call that opens the same link sees the same icons in the same places.

export const LEVELS = {
  little: { label: "Little", ages: "3 to 5", count: 10, size: 0.16, lookalikes: 0, rotate: 0 },
  kid: { label: "Kid", ages: "6 to 9", count: 40, size: 0.095, lookalikes: 4, rotate: 0 },
  grown: { label: "Grown-up", ages: "10 and up", count: 150, size: 0.06, lookalikes: 30, rotate: 0 },
  expert: { label: "Expert", ages: "for the brave", count: 300, size: 0.045, lookalikes: 70, rotate: 35 },
};

// mulberry32: a tiny seeded random generator, good enough for a game.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function newSeed() {
  return 1000 + Math.floor(Math.random() * 9000);
}

// Lays out a board. `aspect` is the scene's height / width. Positions are fractions of the
// board's width (x) and height (y); `size` is the icon's diameter as a fraction of the width.
// Returns [{ id, x, y, size, rot, target }], the target first.
export function layout({ board, level, seed, aspect }) {
  const L = LEVELS[level];
  if (!L) throw new Error(`unknown level ${level}`);
  const rand = rng(seed * 31 + level.length);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const size = L.size;
  // Distances are measured in width units, so y is scaled by the aspect.
  const dist = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * aspect);
  const margin = size * 0.6;
  const spot = () => ({ x: margin + rand() * (1 - 2 * margin), y: (margin + rand() * (aspect - 2 * margin)) / aspect });
  const rot = () => (L.rotate ? Math.round((rand() * 2 - 1) * L.rotate) : 0);

  const target = { id: board.target, ...spot(), size, rot: rot(), target: true };
  const icons = [target];
  // The target always stands clear, so no decoy covers it; decoys may touch each other on
  // the dense levels when there's no free room left after a few tries.
  const clearOfTarget = size * 1.05;
  const spacing = size * 0.95;
  const lookalikes = board.lookalikes.filter((id) => id !== board.target);
  const others = board.decoys.filter((id) => id !== board.target && !lookalikes.includes(id));

  for (let i = 1; i < L.count; i++) {
    const id = i <= L.lookalikes && lookalikes.length ? pick(lookalikes) : pick(others.length ? others : lookalikes);
    let best = null;
    let bestGap = -1;
    for (let t = 0; t < 40; t++) {
      const p = spot();
      if (dist(p, target) < clearOfTarget) continue;
      let gap = Infinity;
      for (let j = 1; j < icons.length; j++) gap = Math.min(gap, dist(p, icons[j]));
      if (gap >= spacing) {
        best = p;
        break;
      }
      if (gap > bestGap) {
        bestGap = gap;
        best = p;
      }
    }
    if (!best) continue; // every try landed on the target; leave this one out
    icons.push({ id, ...best, size, rot: rot(), target: false });
  }
  return icons;
}

// The board's place in the address: #<board>/<scene>/<level>/<seed>
export function encode({ board, scene, level, seed }) {
  return `#${board}/${scene}/${level}/${seed}`;
}

export function decode(hash) {
  const m = /^#([\w-]+)\/([\w-]+)\/(\w+)\/(\d{1,9})$/.exec(hash || "");
  if (!m || !LEVELS[m[3]]) return null;
  return { board: m[1], scene: m[2], level: m[3], seed: Number(m[4]) };
}
