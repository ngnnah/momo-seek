// Playing together: the lobby, the rounds and the scoreboards. app.js draws the board itself;
// this file decides what the game says to do and tells app.js through `hooks`.
import * as mp from "./mp.js";
import { COUNTDOWN_MS, roundPlan, roundOutcome, matchStatus, expectedPlayers, adjusted, GAVE_UP, hintAllowed, defaultPlay, isFun, hostLevels, roundLevels, roundLevel, rampLevels, funRound } from "./match.js";
import { LEVELS } from "./layout.js";
import { displayName } from "./names.js";
import { gameStatus } from "./games.js";

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

let hooks; // { store, toast, catalog(), playRound(spec, mpInfo), showScreen(name), share(url, text) }
let code = null; // the game's name, happy-peach
let room = null; // its record
let stop = null; // stops the game listener
let stopJoin = null;
let shownRound = 0;
let showScoresAt = 0; // a found board shows its scoreboard a moment later, after the hit animation
let timer = null;
let ending = false; // this phone is already writing the game's end
let cheered = new Set(); // "round:pid" of finds already cheered, so each shows once

export const init = (h) => (hooks = h);

export function pid() {
  let id = hooks.store.get("mp-id");
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
    hooks.store.set("mp-id", id);
  }
  return id;
}

export const link = (c = code) => `${location.origin}${location.pathname}#g/${c}`;
const shareText = () => `Momo Seek, game ${displayName(code)}`;

export async function create(spec) {
  try {
    const c = await mp.within(8000, mp.createGame(spec, pid(), { mode: "together", rounds: 3, play: defaultPlay(spec.level) }));
    location.hash = `g/${c}`;
  } catch {
    hooks.toast("Can't reach the game server");
  }
}

export async function enter(c) {
  if (c === code && room) return render();
  leave();
  code = c;
  hooks.showScreen("room");
  $("#room-body").innerHTML = "<p class='lede'>Opening the game…</p>";
  try {
    await mp.connect();
  } catch {
    hooks.toast("Can't reach the game server");
    location.hash = "";
    return;
  }
  if (code !== c) return;
  stop = mp.watchGame(c, (r) => {
    room = r;
    render();
  });
  setTimeout(() => code === c && !room && hooks.toast("Still connecting…"), 6000);
}

export function leave() {
  stop?.();
  stopJoin?.();
  clearInterval(timer);
  stop = stopJoin = null;
  code = room = null;
  shownRound = 0;
  ending = false;
  cheered = new Set();
  $("#scores").hidden = true;
}

const me = () => room?.players?.[pid()];
const isHost = () => room?.host === pid();
const rounds = () => room.rounds;
const fun = () => isFun(room);
const label = (l) => LEVELS[l]?.label ?? l;
const plan = () => {
  const { sets, scenes } = hooks.catalog();
  return roundPlan(room.board, rounds(), sets.map((s) => s.id), scenes.map((s) => s.id));
};
const names = (pids) => pids.map((p) => room.players?.[p]?.name || "Player");
const end = (status, extra) => {
  if (ending) return;
  ending = true;
  mp.endGame(code, status, extra).catch(() => {});
};

function render() {
  if (!code) return;
  if (!room) {
    hooks.toast("That game is gone");
    location.hash = "";
    return;
  }
  if (me() && !stopJoin) stopJoin = mp.join(code, pid(), me().name); // back after a reload: show online again
  if (gameStatus(room, mp.serverNow()) === "cancelled") {
    shownRound = 0;
    $("#scores").hidden = true;
    hooks.showScreen("room");
    return renderLobby();
  }
  if (!room.round || !me()) {
    shownRound = 0;
    $("#scores").hidden = true;
    hooks.showScreen("room");
    return renderLobby();
  }
  if (shownRound !== room.round) {
    shownRound = room.round;
    for (const p of Object.keys(room.results?.[room.round] || {})) cheered.add(`${room.round}:${p}`);
    startPlay();
  }
  hooks.roomChanged?.();
  if (fun()) cheer();
  renderScores();
}

// Just for fun: when someone finds it, everyone sees a cheer with their name.
function cheer() {
  for (const [p, r] of Object.entries(room.results?.[room.round] || {})) {
    const key = `${room.round}:${p}`;
    if (cheered.has(key)) continue;
    cheered.add(key);
    if (p !== pid() && r.ms !== GAVE_UP) hooks.toast(`${room.players?.[p]?.name || "Someone"} found it! Hooray!`);
  }
}

// ---------- lobby ----------

const levelOptions = (cur) =>
  Object.entries(LEVELS)
    .map(([k, L]) => `<option value="${k}" ${k === cur ? "selected" : ""}>${L.label} · ${L.ages}</option>`)
    .join("");

function renderLobby() {
  const { sets, scenes } = hooks.catalog();
  const set = sets.find((s) => s.id === room.board.board);
  const scene = scenes.find((s) => s.id === room.board.scene);
  const players = Object.entries(room.players || {}).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const host = isHost();
  const joined = !!me();
  const started = !!room.round;
  const state = gameStatus(room, mp.serverNow());
  const open = !started && state === "active"; // settings still open
  // Compete: the host sets every round's level. Just for fun: each player sets their own.
  const mine = fun() ? roundLevels(room, pid()) : hostLevels(room);
  const canLevel = open && (fun() ? joined : host);
  const note =
    state === "cancelled"
      ? `<p>This game was cancelled.</p>`
      : state === "completed"
        ? `<p>This game is over.</p>`
        : started
          ? `<p>This match has already started. Ask for a new game.</p>`
          : joined
            ? `<p>${players.length === 1 ? "Waiting for friends. Share the link." : "Ready? The first one to tap Start starts it for everyone."}</p>`
            : `<label class="num">Your name <input id="name" maxlength="16" autocomplete="nickname" value="${esc(hooks.store.get("mp-name") || "")}"></label>
               <button class="primary" id="join" type="button">Join</button>`;
  $("#room-body").innerHTML = `
    <h1>Play together</h1>
    <p class="lede">Game <b class="code">${displayName(code)}</b> · ${set?.title ?? "?"} · ${scene?.title ?? "?"}</p>
    <div class="board-card">
      ${note}
      <fieldset class="players"><legend>In the game (${players.length})</legend>
        ${players.map(([p, v]) => `<span class="${v.online === false ? "away" : ""}">${esc(v.name)}${p === room.host ? " <small>host</small>" : ""}</span>`).join("") || "<small>Nobody yet</small>"}
      </fieldset>
      <fieldset class="rounds"><legend>How to play</legend>
        ${[
          ["compete", "Compete"],
          ["fun", "Just for fun"],
        ]
          .map(([v, t]) => `<label><input type="radio" name="play" value="${v}" ${room.play === v ? "checked" : ""} ${host && open ? "" : "disabled"}><span>${t}</span></label>`)
          .join("")}
      </fieldset>
      <p class="rules-note">${fun() ? "No winners. Hints as many as you like, and everyone cheers when someone finds it. Each player picks their own levels." : "One wide hint each for the whole match. The fastest wins each round, and the match has a champion."}</p>
      <fieldset class="rounds"><legend>${fun() ? "Rounds" : "Rounds, best of"}</legend>
        ${[3, 5].map((n) => `<label><input type="radio" name="rounds" value="${n}" ${rounds() === n ? "checked" : ""} ${host && open ? "" : "disabled"}><span>${n}</span></label>`).join("")}
      </fieldset>
      <fieldset class="levels-by-round"><legend>${fun() ? "Your level each round" : "Level each round"}</legend>
        ${mine.map((l, i) => `<label class="lv"><span>Round ${i + 1}</span><select data-round="${i + 1}" ${canLevel ? "" : "disabled"}>${levelOptions(l)}</select></label>`).join("")}
        <button type="button" id="ramp" ${canLevel ? "" : "disabled"}>Ramp up</button>
        ${!canLevel && open ? `<small>${fun() ? "Join to pick your levels." : "The host picks the levels."}</small>` : ""}
      </fieldset>
      <p class="rules-note">Every round has a new place and a new thing to find.</p>
      <div class="go">
        <button type="button" id="room-share">Share link</button>
        ${host && open ? `<button type="button" id="room-cancel">Cancel game</button>` : ""}
        <button class="primary" id="room-start" type="button" ${joined && open ? "" : "disabled"}>Start</button>
      </div>
    </div>
    <button type="button" id="room-home">Home</button>`;
  const join = $("#join");
  if (join) {
    const go = () => {
      const name = $("#name").value.trim().slice(0, 16);
      if (!name) return $("#name").focus();
      hooks.store.set("mp-name", name);
      stopJoin?.();
      stopJoin = mp.join(code, pid(), name);
    };
    join.addEventListener("click", go);
    $("#name").addEventListener("keydown", (e) => e.key === "Enter" && go());
  }
  const cant = () => hooks.toast("Can't change that now");
  for (const r of document.querySelectorAll("input[name=rounds]")) r.addEventListener("change", () => mp.setRounds(code, Number(r.value)).catch(cant));
  for (const r of document.querySelectorAll("input[name=play]")) r.addEventListener("change", () => mp.setPlay(code, r.value).catch(cant));
  const setLevels = (map) => (fun() ? mp.setMyLevels(code, pid(), map) : mp.setLevels(code, map)).catch(cant);
  for (const s of document.querySelectorAll(".levels-by-round select")) s.addEventListener("change", () => setLevels({ [s.dataset.round]: s.value }));
  $("#ramp").addEventListener("click", () => setLevels(Object.fromEntries(rampLevels(rounds()).map((l, i) => [i + 1, l]))));
  $("#room-share").addEventListener("click", () => hooks.share(link(), shareText()));
  $("#room-cancel")?.addEventListener("click", () => end("cancelled"));
  $("#room-start").addEventListener("click", () => mp.startRound(code, 1).catch(() => {}));
  $("#room-home").addEventListener("click", () => (location.hash = ""));
}

// ---------- a round ----------

function startPlay() {
  const round = room.round;
  const spec = { ...plan()[round - 1], level: roundLevel(room, pid(), round) };
  const myResult = room.results?.[round]?.[pid()];
  const goServer = room.startAt + COUNTDOWN_MS;
  const info = {
    name: code,
    round,
    rounds: rounds(),
    fun: fun(),
    goAt: performance.now() + (goServer - mp.serverNow()),
    done: !!myResult,
    hintAllowed: () => fun() || hintAllowed(me()?.hint ? 1 : 0),
    useHint: () => !fun() && mp.useHint(code, pid(), round).catch(() => {}),
    finish: (r) => {
      showScoresAt = Date.now() + (r.ms === GAVE_UP ? 0 : 900);
      mp.submit(code, round, pid(), r).catch(() => hooks.toast("Couldn't save your time"));
      clearTimeout(timer);
      timer = setTimeout(renderScores, r.ms === GAVE_UP ? 0 : 950);
    },
    link: link(),
  };
  hooks.playRound(spec, info);
}

function renderScores() {
  const card = $("#scores");
  const round = room.round;
  const mine = room.results?.[round]?.[pid()];
  if (!mine || Date.now() < showScoresAt) {
    card.hidden = true;
    return;
  }
  const results = room.results?.[round] || {};
  const pids = Object.keys(room.players);
  const expected = expectedPlayers(room.players, results);
  const lvl = label(roundLevel(room, pid(), round));
  const actions = (over, complete) => `
    ${complete && !over ? `<button class="primary" id="next-round">Next round</button>` : ""}
    <button id="scores-share">Share link</button>
    ${isHost() && !over ? `<button id="scores-cancel">Cancel game</button>` : ""}
    <button id="scores-home">Home</button>`;
  const wire = (round) => {
    $("#next-round")?.addEventListener("click", () => mp.startRound(code, round + 1).catch(() => {}));
    $("#scores-share").addEventListener("click", () => hooks.share(link(), shareText()));
    $("#scores-cancel")?.addEventListener("click", () => end("cancelled"));
    $("#scores-home").addEventListener("click", () => (location.hash = ""));
  };
  if (fun()) {
    const f = funRound(expected, results);
    const over = f.complete && round >= rounds();
    if (over && room.status === "active") end("completed");
    const rows = pids.map((p) => ({ p, v: room.players[p] })).sort((a, b) => a.v.name.localeCompare(b.v.name));
    const cell = (p) => (results[p] ? (results[p].ms === GAVE_UP ? "gave up" : "found it!") : "still looking…");
    card.querySelector(".card").innerHTML = `
      <h2>${over ? "All done" : `Round ${round} of ${rounds()}`} · ${lvl}</h2>
      <p>${over ? "Well played, everyone!" : f.complete ? "Everyone is done." : "Waiting for the others…"}</p>
      <table class="score">
        <tr><th>Player</th><th>This round</th></tr>
        ${rows.map(({ p, v }) => `<tr><td>${esc(v.name)}${p === pid() ? " (you)" : ""}<small>${label(roundLevel(room, p, round))}</small></td><td>${cell(p)}</td></tr>`).join("")}
      </table>
      <small>Just for fun: no winners.</small>
      ${actions(over, f.complete)}`;
    card.hidden = false;
    return wire(round);
  }
  const out = roundOutcome(expected, results);
  const played = [];
  for (let r = 1; r < round; r++) played.push(room.results?.[r] || {});
  if (out.complete) played.push(results);
  const status = matchStatus(rounds(), played, pids);
  if (status.over && room.status === "active") end("completed", { winner: names(status.champions).join(" and ").slice(0, 40) });
  const rows = pids
    .map((p) => ({ p, r: results[p], v: room.players[p] }))
    .sort((a, b) => adjusted(a.r) - adjusted(b.r) || (a.r ? -1 : 1));
  const cell = (r) => {
    if (!r) return "…";
    if (r.ms === GAVE_UP) return "gave up";
    const bits = [mmss(r.ms)];
    if (r.misses) bits.push(`${r.misses} miss${r.misses === 1 ? "" : "es"}`);
    if (r.hints) bits.push("hint");
    return `<b>${mmss(adjusted(r))}</b><small>${bits.join(" · ")}</small>`;
  };
  let head = `Round ${round} of ${rounds()} · ${lvl}`;
  let note = out.complete ? (out.winners.length ? `${names(out.winners).join(" and ")} won the round.` : "Nobody found it.") : "Waiting for the others…";
  if (status.over) {
    head = "Match over";
    note = status.champions.length === 1 ? `${names(status.champions)[0]} wins the match!` : `${names(status.champions).join(" and ")} share the win.`;
  }
  card.querySelector(".card").innerHTML = `
    <h2>${head}</h2>
    <p>${esc(note)}</p>
    <table class="score">
      <tr><th>Player</th><th>Time</th><th>Wins</th></tr>
      ${rows
        .map(
          ({ p, r, v }) =>
            `<tr class="${out.winners.includes(p) ? "win" : ""}"><td>${esc(v.name)}${p === pid() ? " (you)" : ""}<small>${v.hint ? "hint used" : "hint left"}</small></td><td>${cell(r)}</td><td>${status.wins[p] || 0}</td></tr>`,
        )
        .join("")}
    </table>
    <small>Time plus 2 s a miss, 5 s a hint.</small>
    ${actions(status.over, out.complete)}`;
  card.hidden = false;
  wire(round);
}
