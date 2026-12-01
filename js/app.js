import { LEVELS, layout, newSeed, encode, decode } from "./layout.js";
import { View } from "./view.js";

const $ = (sel, el = document) => el.querySelector(sel);
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

let BOARDS = [];
let game = null; // { spec, board, scene, aspect, target, start, misses, hints, timer, found, pendingMiss }
let view = null;

const icon = (id) => `icons/${id}.png`;
// A scene's pictures: its own `parts` paths (several stack into one tall board, or one borrowed
// from another board), else boards/<board>/scenes/<scene>.webp.
const sceneParts = (board, scene) => scene.parts || [`boards/${board.id}/scenes/${scene.id}.webp`];
const fmt = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.hidden = true), 2200);
}

// ---------- home ----------

function renderHome() {
  document.body.dataset.screen = "home";
  stopTimer();
  const list = $("#boards");
  list.innerHTML = "";
  const lastLevel = store.get("level") || "kid";
  for (const b of BOARDS) {
    const card = document.createElement("form");
    card.className = "board-card";
    const lastScene = store.get(`scene:${b.id}`) || b.scenes[0].id;
    card.innerHTML = `
      <header>
        <img class="target-chip" src="${icon(b.target)}" alt="">
        <div><h2>${b.title}</h2><p>${b.blurb}</p></div>
      </header>
      <fieldset class="scenes"><legend>View</legend>
        ${b.scenes
          .map(
            (s) => `<label><input type="radio" name="scene" value="${s.id}" ${s.id === lastScene ? "checked" : ""}>
              <img src="${sceneParts(b, s)[0]}" alt="" loading="lazy"><span>${s.title}</span></label>`,
          )
          .join("")}
      </fieldset>
      <fieldset class="levels"><legend>Level</legend>
        ${Object.entries(LEVELS)
          .map(
            ([k, L]) => `<label><input type="radio" name="level" value="${k}" ${k === lastLevel ? "checked" : ""}>
              <span><b>${L.label}</b><small>${L.ages} · ${L.count} icons</small></span></label>`,
          )
          .join("")}
      </fieldset>
      <div class="go">
        <label class="num">Board number <input name="seed" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="new"></label>
        <button class="primary" type="submit">Play</button>
      </div>`;
    card.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(card);
      const level = f.get("level");
      const scene = f.get("scene");
      store.set("level", level);
      store.set(`scene:${b.id}`, scene);
      const seed = Number(f.get("seed")) || newSeed();
      location.hash = encode({ board: b.id, scene, level, seed });
    });
    list.append(card);
  }
}

// ---------- play ----------

function stopTimer() {
  if (game?.timer) clearInterval(game.timer);
}

async function renderPlay(spec) {
  const board = BOARDS.find((b) => b.id === spec.board);
  const scene = board?.scenes.find((s) => s.id === spec.scene);
  if (!board || !scene) {
    toast("That board isn't here any more");
    location.hash = "";
    return;
  }
  stopTimer();
  document.body.dataset.screen = "play";
  game = { spec, board, scene, start: 0, misses: 0, hints: 0, timer: null, found: false };

  const L = LEVELS[spec.level];
  $("#play-title").textContent = `${board.title}`;
  $("#play-sub").textContent = `${scene.title} · ${L.label} · board ${spec.seed}`;
  $("#find-icon").src = icon(board.target);
  $("#start-icon").src = icon(board.target);
  $("#start-num").textContent = spec.seed;
  $("#clock").textContent = "0:00";
  $("#found").hidden = true;
  $("#start").hidden = false;

  const world = $("#world");
  world.innerHTML = "";
  // A scene is one picture, or several stacked top to bottom into one tall board.
  const imgs = await Promise.all(
    sceneParts(board, scene).map(async (src) => {
      const img = new Image();
      img.className = "scene";
      img.alt = "";
      img.draggable = false;
      img.src = src;
      await img.decode().catch(() => {});
      return img;
    }),
  );
  const heights = imgs.map((i) => (i.naturalWidth ? i.naturalHeight / i.naturalWidth : 1.5));
  const aspect = heights.reduce((a, b) => a + b, 0);
  game.aspect = aspect;
  let top = 0;
  imgs.forEach((img, k) => {
    img.style.top = `${(top / aspect) * 100}%`;
    img.style.height = `${(heights[k] / aspect) * 100}%`;
    top += heights[k];
    world.append(img);
  });

  for (const p of layout({ board, level: spec.level, seed: spec.seed, aspect, area: scene.area })) {
    const pin = document.createElement("div");
    pin.className = LEVELS[spec.level].badge ? "pin" : "pin bare";
    if (p.variant) pin.dataset.variant = p.variant;
    if (p.target) {
      pin.dataset.target = "1";
      game.target = p;
    }
    pin.style.left = `${p.x * 100}%`;
    pin.style.top = `${p.y * 100}%`;
    pin.style.width = `${p.size * 100}%`;
    pin.style.setProperty("--rot", `${p.rot}deg`);
    pin.innerHTML = `<img src="${icon(p.id)}" alt="" draggable="false">`;
    world.append(pin);
  }
  view.reset(aspect);
  // ?auto skips the start card (for check.sh's screenshots).
  if (new URLSearchParams(location.search).has("auto")) begin();
}

function begin() {
  $("#start").hidden = true;
  game.start = performance.now();
  game.timer = setInterval(() => ($("#clock").textContent = fmt(performance.now() - game.start)), 250);
}

// Where a screen point falls on the board, as fractions of the board's width and height.
function boardPoint(e) {
  const r = $("#world").getBoundingClientRect();
  return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height, r };
}

function onTap(e) {
  if (!game || game.found || !game.start) return;
  const { fx, fy } = boardPoint(e);
  // The tap goes to the icon on top under the finger; on bare ground, to the nearest icon
  // within 12 px. It wins only when that icon is the real target, not an impostor beside it.
  let pin = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.classList?.contains("pin"));
  if (!pin) {
    let best = 12;
    for (const p of document.querySelectorAll("#world .pin")) {
      const b = p.getBoundingClientRect();
      const d = Math.hypot(b.x + b.width / 2 - e.clientX, b.y + b.height / 2 - e.clientY) - b.width / 2;
      if (d < best) [best, pin] = [d, p];
    }
  }
  if (pin?.dataset.target) return win(pin);
  // A miss is counted a moment later, so the first tap of a double-tap zoom isn't one.
  clearTimeout(game.pendingMiss);
  game.pendingMiss = setTimeout(() => {
    game.misses++;
    const x = document.createElement("div");
    x.className = "miss";
    x.style.left = `${fx * 100}%`;
    x.style.top = `${fy * 100}%`;
    x.style.setProperty("--inv", 1 / view.s);
    $("#world").append(x);
    setTimeout(() => x.remove(), 700);
  }, 320);
}

function onDoubleTap() {
  clearTimeout(game?.pendingMiss);
}

function win(pin) {
  game.found = true;
  clearTimeout(game.pendingMiss);
  stopTimer();
  const ms = performance.now() - game.start;
  pin.classList.add("hit");
  $(".hint-ring")?.remove();
  const bits = [fmt(ms)];
  bits.push(game.misses === 1 ? "1 miss" : `${game.misses} misses`);
  if (game.hints) bits.push(game.hints === 1 ? "1 hint" : `${game.hints} hints`);
  $("#found-stats").textContent = bits.join(" · ");
  setTimeout(() => ($("#found").hidden = false), 900);
}

function hint() {
  if (!game || game.found || !game.start) return;
  game.hints++;
  const t = game.target;
  // The first hint rings a wide area, the next ones tighter, never centred on the target.
  const radius = game.hints === 1 ? 0.3 : game.hints === 2 ? 0.17 : 0.09; // fraction of the board's width
  const a = Math.random() * Math.PI * 2;
  const off = radius * 0.5 * Math.random();
  const cx = t.x + Math.cos(a) * off;
  const cy = t.y + (Math.sin(a) * off) / game.aspect;
  let ring = $(".hint-ring");
  if (!ring) {
    ring = document.createElement("div");
    ring.className = "hint-ring";
    $("#world").append(ring);
  }
  ring.style.width = `${radius * 200}%`;
  ring.style.left = `${cx * 100}%`;
  ring.style.top = `${cy * 100}%`;
  // Bring the ringed area into view, filling most of the screen's width.
  view.focus(cx, cy, Math.max(view.minScale, 0.8 / (radius * 2)));
}

async function share() {
  const url = location.href;
  const text = `${game.board.title} ${game.scene.title}, ${LEVELS[game.spec.level].label}, board ${game.spec.seed}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: "Momo Seek", text, url });
      return;
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied");
  } catch {
    toast(url);
  }
}

function again() {
  location.hash = encode({ ...game.spec, seed: newSeed() });
}

// ---------- wiring ----------

function route() {
  const spec = decode(location.hash);
  if (spec) renderPlay(spec);
  else renderHome();
  scrollTo(0, 0);
}

async function main() {
  const res = await fetch("boards/boards.json");
  BOARDS = (await res.json()).boards;
  view = new View($("#field"), $("#world"), { onTap, onDoubleTap });
  $("#zoom-in").addEventListener("click", () => view.zoomBy(1.8));
  $("#zoom-out").addEventListener("click", () => view.zoomBy(1 / 1.8));
  $("#start").addEventListener("click", begin);
  $("#hint").addEventListener("click", hint);
  $("#share").addEventListener("click", share);
  $("#found-share").addEventListener("click", share);
  $("#again").addEventListener("click", again);
  $("#home").addEventListener("click", () => (location.hash = ""));
  $("#found-home").addEventListener("click", () => (location.hash = ""));
  addEventListener("hashchange", route);
  route();
}

main();
