// Pure board logic: the same (board, level, seed) always gives the same board,
// so every phone on a call that opens the same link sees the same icons in the same places.

// count: icons on the board, the target included. size: an icon's diameter as a fraction of
// the board's width; jitter varies it by up to that share either way, so size gives nothing away.
// lookalikes: decoys drawn from the board's look-alike list. impostors: copies of the target
// itself, changed (mirrored, upside down, recoloured): tapping one is a miss. rotate: the most
// any icon tilts, in degrees. clear: how far decoys keep from the target, in icon sizes; under 1
// lets them cover part of it. badge: icons sit on white round badges; without, logos sit
// straight on the scene and blend into it.
export const LEVELS = {
  little: { label: "Little", ages: "3 to 5", count: 10, size: 0.16, jitter: 0, lookalikes: 0, impostors: 0, rotate: 0, clear: 1.05, badge: true },
  kid: { label: "Kid", ages: "6 to 9", count: 40, size: 0.095, jitter: 0, lookalikes: 4, impostors: 0, rotate: 0, clear: 1.05, badge: true },
  grown: { label: "Grown-up", ages: "10 and up", count: 150, size: 0.06, jitter: 0, lookalikes: 30, impostors: 0, rotate: 0, clear: 1.05, badge: true },
  expert: { label: "Expert", ages: "for the brave", count: 400, size: 0.042, jitter: 0.35, lookalikes: 140, impostors: 30, rotate: 45, clear: 0.7, badge: false },
};

// How an impostor differs from the real target; app.js draws each.
export const VARIANTS = ["mirror", "upside", "orange", "pink", "dark"];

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
// Returns [{ id, x, y, size, rot, target, variant }], the target first; variant is set only on
// impostors.
// `area` ({ top, bottom }, fractions of the height) keeps icons off part of a scene, such as
// the sky above Fuji; without it the whole scene is used.
export function layout({ board, level, seed, aspect, area = {} }) {
  const top = (area.top ?? 0) * aspect;
  const span = ((area.bottom ?? 1) - (area.top ?? 0)) * aspect;
  const L = LEVELS[level];
  if (!L) throw new Error(`unknown level ${level}`);
  const rand = rng(seed * 31 + level.length);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  // A set can make its icons bigger (`scale`), use fewer of its look-alikes (`lookalikeShare`) and
  // limit how its impostors may differ (`variants`; [] for none, as for glasses, whose mirror
  // image is the same glasses). A set without these fields lays out exactly as before.
  const scale = board.scale ?? 1;
  const variants = board.variants ?? VARIANTS;
  const impostors = variants.length ? L.impostors : 0;
  const nLookalikes = Math.round(L.lookalikes * (board.lookalikeShare ?? 1));
  const sizeOf = () => L.size * scale * (1 + (rand() * 2 - 1) * L.jitter);
  // Distances are measured in width units, so y is scaled by the aspect.
  const dist = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * aspect);
  const margin = L.size * scale * (1 + L.jitter) * 0.6;
  const spot = () => ({ x: margin + rand() * (1 - 2 * margin), y: (top + margin + rand() * (span - 2 * margin)) / aspect });
  const rot = () => (L.rotate ? Math.round((rand() * 2 - 1) * L.rotate) : 0);

  const target = { id: board.target, ...spot(), size: sizeOf(), rot: rot(), target: true };
  const icons = [target];
  const lookalikes = board.lookalikes.filter((id) => id !== board.target);
  const others = board.decoys.filter((id) => id !== board.target && !lookalikes.includes(id));

  for (let i = 1; i < L.count; i++) {
    let id;
    let variant;
    if (i <= impostors) {
      id = board.target;
      variant = variants[i % variants.length];
    } else if (i <= impostors + nLookalikes && lookalikes.length) id = pick(lookalikes);
    else id = pick(others.length ? others : lookalikes);
    const size = sizeOf();
    // Decoys keep `clear` icon sizes from the target: above 1 it stands free, below 1 they
    // may cover part of it. They may touch each other on the dense levels when a few tries
    // find no free room.
    const clearOfTarget = ((size + target.size) / 2) * L.clear;
    let best = null;
    let bestGap = -1;
    for (let t = 0; t < 40; t++) {
      const p = spot();
      if (dist(p, target) < clearOfTarget) continue;
      let gap = Infinity;
      for (let j = 1; j < icons.length; j++) gap = Math.min(gap, dist(p, icons[j]) - (size + icons[j].size) / 2);
      if (gap >= -0.05 * size) {
        best = p;
        break;
      }
      if (gap > bestGap) {
        bestGap = gap;
        best = p;
      }
    }
    if (!best) continue; // every try landed on the target; leave this one out
    const icon = { id, ...best, size, rot: rot(), target: false };
    if (variant) {
      icon.variant = variant;
      if (variant === "upside") icon.rot += 180;
    }
    icons.push(icon);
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
