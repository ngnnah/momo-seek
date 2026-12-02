import { LEVELS, layout, newSeed, encode, decode } from "./layout.js";
import { View } from "./view.js";
import * as room from "./room.js";
import * as mp from "./mp.js";
import { displayName, parseGameName } from "./names.js";
import { gameStatus, listGames } from "./games.js";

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

let SETS = []; // things to find: a target, its look-alikes, other decoys
let SCENES = []; // places to hide them; any set goes on any scene
let game = null; // { spec, set, scene, aspect, target, start, misses, hints, timer, found, pendingMiss }
let view = null;

const icon = (id) => `icons/${id}.png`;
// A scene's pictures: its `parts` (several stack top to bottom into one tall board), else scenes/<id>.webp.
const sceneParts = (scene) => (scene.parts || [scene.id]).map((p) => `scenes/${p}.webp`);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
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
  game = null; // a board still loading sees this and doesn't draw
  const form = $("#picker");
  const lastSet = store.get("set") || SETS[0].id;
  const lastScene = store.get("scene") || SCENES[0].id;
  const lastLevel = store.get("level") || "kid";
  const radio = (name, value, checked) => `<input type="radio" name="${name}" value="${value}" ${checked ? "checked" : ""}>`;
  form.innerHTML = `
    <fieldset class="sets"><legend>Find</legend>
      ${SETS.map((t) => `<label>${radio("set", t.id, t.id === lastSet)}<span><img src="${icon(t.target)}" alt="">${t.title}</span></label>`).join("")}
    </fieldset>
    <fieldset class="scenes"><legend>Where</legend>
      ${SCENES.map(
        (s) => `<label>${radio("scene", s.id, s.id === lastScene)}<img src="${sceneParts(s)[0]}" alt="" loading="lazy"><span>${s.title}${s.parts ? " ↕" : ""}</span></label>`,
      ).join("")}
    </fieldset>
    <fieldset class="levels"><legend>Level</legend>
      ${Object.entries(LEVELS)
        .map(([k, L]) => `<label>${radio("level", k, k === lastLevel)}<span><b>${L.label}</b><small>${L.ages} · ${L.count} icons</small></span></label>`)
        .join("")}
    </fieldset>
    <div class="go">
      <label class="num">Game name <input name="game" maxlength="30" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="new, or HAPPY PEACH"></label>
      <button type="button" id="shuffle">Surprise me</button>
      <button type="button" id="together">Play together</button>
      <button class="primary" type="submit">Play</button>
    </div>`;
  $("#together").addEventListener("click", () => {
    const f = new FormData(form);
    room.create({ board: f.get("set"), scene: f.get("scene"), level: f.get("level"), seed: newSeed() });
  });
  $("#shuffle").addEventListener("click", () => {
    $(`input[name=set][value="${pick(SETS).id}"]`, form).checked = true;
    $(`input[name=scene][value="${pick(SCENES).id}"]`, form).checked = true;
  });
  showGames(++gamesToken);
}

// ---------- the Games list ----------

let gamesToken = 0;
async function showGames(token) {
  const box = $("#games");
  box.hidden = false;
  box.innerHTML = "<h2>Games</h2><p class='lede'>Loading…</p>";
  let map;
  try {
    map = await mp.within(8000, mp.recentGames());
  } catch {
    if (token === gamesToken) box.hidden = true; // no database: no list, play carries on
    return;
  }
  if (token !== gamesToken) return;
  const now = mp.serverNow();
  const { open, recent } = listGames(map, now);
  const title = (g) => `${SETS.find((t) => t.id === g.board.board)?.title ?? g.board.board} · ${SCENES.find((c) => c.id === g.board.scene)?.title ?? g.board.scene}`;
  const result = (g) => {
    if (g.state === "cancelled") return "cancelled";
    if (g.state === "active") return g.mode === "solo" ? "playing" : "waiting";
    if (g.mode === "solo") return g.result ? fmt(g.result.ms) : "done";
    return g.winner ? `${esc(g.winner)} won` : "just for fun";
  };
  const row = (g, tag) =>
    `<li class="${g.state}"><a href="#g/${g.name}"><b>${displayName(g.name)}</b><span>${esc(title(g))} · ${g.mode === "together" ? `${Object.keys(g.players || {}).length} playing` : "solo"}</span><em>${tag}</em></a></li>`;
  box.innerHTML = `<h2>Games</h2>
    ${open.length ? `<h3>Join a game</h3><ul class="games">${open.map((g) => row(g, "Join")).join("")}</ul>` : ""}
    ${recent.length ? `<h3>Recent</h3><ul class="games">${recent.map((g) => row(g, result(g))).join("")}</ul>` : open.length ? "" : "<p class='lede'>No games yet.</p>"}
    <button type="button" id="games-refresh">Refresh</button>`;
  $("#games-refresh").addEventListener("click", () => showGames(++gamesToken));
}

function onPlay(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const typed = String(f.get("game") || "").trim();
  if (typed) {
    // A game name opens that game's exact board, whatever is picked above.
    const name = parseGameName(typed);
    if (!name) return toast("No game has that name");
    location.hash = `g/${name}`;
    return;
  }
  const spec = { board: f.get("set"), scene: f.get("scene"), level: f.get("level"), seed: newSeed() };
  store.set("set", spec.board);
  store.set("scene", spec.scene);
  store.set("level", spec.level);
  startSolo(spec);
}

// A solo game is named when its board opens. If the database doesn't answer in a moment, the plain
// board link opens instead: solo never waits on the network.
let starting = false;
async function startSolo(spec) {
  if (starting) return;
  starting = true;
  let hash = encode(spec);
  try {
    hash = `g/${await mp.within(3000, mp.createGame(spec, room.pid(), { mode: "solo" }))}`;
  } catch {}
  starting = false;
  location.hash = hash;
}

// #g/<name>: a game by its name. A together game opens its lobby, a solo game its exact board.
let routeToken = 0;
async function openGame(name, token) {
  stopTimer();
  game = null;
  room.leave();
  document.body.dataset.screen = "room";
  $("#room-body").innerHTML = "<p class='lede'>Opening the game…</p>";
  let g;
  try {
    g = await mp.within(8000, mp.getGame(name));
  } catch {
    if (token !== routeToken) return;
    toast("Can't reach the game server");
    location.hash = "";
    return;
  }
  if (token !== routeToken) return;
  if (!g) {
    toast(`No game called ${displayName(name)}`);
    location.hash = "";
    return;
  }
  if (g.mode === "together") return room.enter(name);
  // Only its maker's phone records the result, and only while the game is active.
  renderPlay(g.board, null, { name, record: g.host === room.pid() && gameStatus(g, mp.serverNow()) === "active" });
}

// ---------- play ----------

function stopTimer() {
  if (game?.timer) clearInterval(game.timer);
  if (game?.foundTimer) clearTimeout(game.foundTimer); // a win's Found card still waiting to show
  if (game?.arm) clearInterval(game.arm);
}

async function renderPlay(spec, mpInfo = null, solo = null) {
  // The link's first part names the set; links from before sets and scenes were split read the same.
  const board = SETS.find((b) => b.id === spec.board);
  const scene = SCENES.find((s) => s.id === spec.scene);
  if (!board || !scene) {
    toast("That board isn't here any more");
    location.hash = "";
    return;
  }
  stopTimer();
  clearInterval(game?.arm);
  document.body.dataset.screen = "play";
  const g = (game = { spec, board, scene, start: 0, misses: 0, hints: 0, timer: null, found: false, mp: mpInfo, solo, name: mpInfo?.name || solo?.name || null });
  $("#giveup").hidden = !mpInfo;
  $("#together-start").hidden = !!mpInfo;
  $("#start-count").hidden = true;
  $("#start-btn").hidden = false;
  $("#scores").hidden = true;
  syncHint();

  const L = LEVELS[spec.level];
  $("#play-title").textContent = `${board.title}`;
  $("#play-sub").textContent = `${mpInfo ? `Round ${mpInfo.round} of ${mpInfo.rounds} · ` : ""}${scene.title} · ${L.label} · ${g.name ? displayName(g.name) : `board ${spec.seed}`}`;
  $("#find-icon").src = icon(board.target);
  $("#start-icon").src = icon(board.target);
  // "Not these": the look-alikes this level actually uses, so the telling detail is clear before the clock runs.
  const used = new Set();
  game.notThese = $("#not-these");
  game.notThese.innerHTML = "";
  $("#start-label").textContent = g.name ? "Game" : "Board";
  $("#start-num").textContent = g.name ? displayName(g.name) : spec.seed;
  $("#found-name").textContent = g.name ? `Game ${displayName(g.name)}` : "";
  $("#clock").textContent = "0:00";
  $("#found").hidden = true;
  $("#start").hidden = false;
  $("#start-btn").textContent = "Loading…";

  const world = $("#world");
  world.innerHTML = "";
  // A scene is one picture, or several stacked top to bottom into one tall board.
  const imgs = await Promise.all(
    sceneParts(scene).map(async (src) => {
      const img = new Image();
      img.className = "scene";
      img.alt = "";
      img.draggable = false;
      img.src = src;
      await img.decode().catch(() => {});
      return img;
    }),
  );
  // A long board's pictures can arrive after the player has moved on (Home, another board):
  // only the newest board draws, else the old one lands on top of it.
  if (game !== g) return;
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
    if (!p.target && board.lookalikes.includes(p.id) && !used.has(p.id) && used.size < 3) {
      used.add(p.id);
      game.notThese.insertAdjacentHTML("beforeend", `<span><img src="${icon(p.id)}" alt=""></span>`);
    }
  }
  game.notThese.hidden = !used.size;
  if (used.size) game.notThese.insertAdjacentHTML("afterbegin", "<small>Not these:</small>");
  view.reset(aspect);
  $("#start-btn").textContent = "Tap to start";
  if (mpInfo) return armRound(g);
  // ?auto skips the start card (for check.sh's screenshots).
  if (new URLSearchParams(location.search).has("auto")) begin();
}

// Playing together: the card counts down to the room's start time, then everyone's clock runs from it.
function armRound(g) {
  const mp = g.mp;
  if (mp.done) {
    g.found = true; // already found it before a reload: the scoreboard shows
    $("#start").hidden = true;
    $("#clock").textContent = "";
    return;
  }
  $("#start-btn").hidden = true;
  const count = $("#start-count");
  count.hidden = false;
  const tick = () => {
    if (game !== g) return clearInterval(g.arm);
    const left = mp.goAt - performance.now();
    if (left > 0) return (count.textContent = `Round ${mp.round} of ${mp.rounds} · ${LEVELS[g.spec.level].label} · starting in ${Math.ceil(left / 1000)}`);
    clearInterval(g.arm);
    count.hidden = true;
    begin(mp.goAt);
  };
  g.arm = setInterval(tick, 100);
  tick();
}

function begin(startAt) {
  if (!game?.target) return; // the board hasn't drawn yet: no clock, nothing to hint at
  $("#start").hidden = true;
  if (game.start) return; // a peek from the Find button: back to the board, the clock still running
  $("#start-btn").textContent = "Keep looking";
  $("#start-btn").hidden = false;
  game.start = typeof startAt === "number" ? startAt : performance.now();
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
  const g = game;
  game.pendingMiss = setTimeout(() => {
    if (game !== g) return; // the player left the board meanwhile
    g.misses++;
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
  if (game.mp) return game.mp.finish({ ms, misses: game.misses, hints: game.hints }); // the room shows the scoreboard
  if (game.solo?.record) mp.finishSolo(game.name, { ms, misses: game.misses, hints: game.hints }).catch(() => {});
  game.foundTimer = setTimeout(() => ($("#found").hidden = false), 900);
}

function hint() {
  if (!game || game.found || !game.start) return;
  // Together, each player gets one hint for the whole match: the widest ring (the first one).
  if (game.mp) {
    if (!game.mp.hintAllowed()) return toast("Your hint is used");
    game.mp.useHint();
    if (!game.mp.fun) game.mp.spent = true; // just for fun: hints as in solo play, as many as wanted
  }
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
  syncHint();
}

// Together, the Hint button shows when this player's one hint is spent.
function syncHint() {
  const b = $("#hint");
  const spent = !!game?.mp && (game.mp.spent || !game.mp.hintAllowed());
  b.textContent = spent ? "Hint used" : "Hint";
  b.classList.toggle("spent", spent);
}

async function giveUp() {
  if (!game?.mp || game.found || !game.start) return;
  game.found = true;
  clearTimeout(game.pendingMiss);
  stopTimer();
  game.mp.finish({ ms: -1, misses: game.misses, hints: game.hints });
}

async function share(url, text) {
  if (typeof url !== "string") {
    // called from a click (the event comes first): this board's link, or the room's
    if (game?.mp) [url, text] = [game.mp.link, `Momo Seek, game ${displayName(game.name)}`];
    else [url, text] = [location.href, `${game.name ? `${displayName(game.name)}: ` : ""}${game.board.title} ${game.scene.title}, ${LEVELS[game.spec.level].label}${game.name ? "" : `, board ${game.spec.seed}`}`];
  }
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
  startSolo({ ...game.spec, seed: newSeed() });
}

// ---------- wiring ----------

function route() {
  const token = ++routeToken;
  const m = /^#(?:g|room)\/([A-Za-z]+-[A-Za-z]+)$/.exec(location.hash);
  if (m) return openGame(m[1].toLowerCase(), token);
  if (location.hash.startsWith("#room/")) {
    // a link from before games had names: those rooms are gone
    toast("That room is gone");
    location.hash = "";
    return;
  }
  room.leave();
  const spec = decode(location.hash);
  if (spec) renderPlay(spec);
  else renderHome();
  scrollTo(0, 0);
}

async function main() {
  const catalog = await (await fetch("catalog.json")).json();
  SETS = catalog.sets;
  SCENES = catalog.scenes;
  room.init({
    store,
    toast,
    share,
    catalog: () => ({ sets: SETS, scenes: SCENES }),
    showScreen: (name) => {
      if (name === "room") {
        stopTimer();
        game = null;
      }
      document.body.dataset.screen = name;
    },
    playRound: (spec, info) => renderPlay(spec, info),
    roomChanged: syncHint,
  });
  $("#picker").addEventListener("submit", onPlay);
  $("#giveup").addEventListener("click", giveUp);
  $("#together-start").addEventListener("click", () => game && room.create(game.spec));
  view = new View($("#field"), $("#world"), { onTap, onDoubleTap });
  $("#zoom-in").addEventListener("click", () => view.zoomBy(1.8));
  $("#zoom-out").addEventListener("click", () => view.zoomBy(1 / 1.8));
  $("#start").addEventListener("click", begin);
  $("#find").addEventListener("click", () => game && !game.found && ($("#start").hidden = false));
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
