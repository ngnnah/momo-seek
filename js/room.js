// Playing together: the lobby, the rounds and the scoreboards. app.js draws the board itself;
// this file decides what the room says to do and tells app.js through `hooks`.
import * as mp from "./mp.js";
import { COUNTDOWN_MS, roundPlan, roundOutcome, matchStatus, expectedPlayers, adjusted, GAVE_UP, hintAllowed } from "./match.js";

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

let hooks; // { store, toast, catalog(), playRound(spec, mpInfo), showScreen(name), share(url, text) }
let code = null;
let room = null;
let stop = null; // stops the room listener
let stopJoin = null;
let shownRound = 0;
let showScoresAt = 0; // a found board shows its scoreboard a moment later, after the hit animation
let timer = null;

export const init = (h) => (hooks = h);

export function pid() {
  let id = hooks.store.get("mp-id");
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
    hooks.store.set("mp-id", id);
  }
  return id;
}

export const link = (c = code) => `${location.origin}${location.pathname}#room/${c}`;

export async function create(spec) {
  try {
    const c = await mp.createRoom(spec, pid(), 3);
    location.hash = `room/${c}`;
  } catch {
    hooks.toast("Can't reach the game server");
  }
}

export async function enter(c) {
  if (c === code && room) return render();
  leave();
  code = c;
  hooks.showScreen("room");
  $("#room-body").innerHTML = "<p class='lede'>Opening the room…</p>";
  try {
    await mp.connect();
  } catch {
    hooks.toast("Can't reach the game server");
    location.hash = "";
    return;
  }
  if (code !== c) return;
  stop = mp.watchRoom(c, (r) => {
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
  $("#scores").hidden = true;
}

const me = () => room?.players?.[pid()];
const rounds = () => room.rounds;
const plan = () => {
  const { sets, scenes } = hooks.catalog();
  return roundPlan(room.board, rounds(), sets.map((s) => s.id), scenes.map((s) => s.id));
};
const names = (pids) => pids.map((p) => room.players?.[p]?.name || "Player");

function render() {
  if (!code) return;
  if (!room) {
    hooks.toast("That room is gone");
    location.hash = "";
    return;
  }
  if (me() && !stopJoin) stopJoin = mp.join(code, pid(), me().name); // back after a reload: show online again
  if (!room.round || !me()) {
    shownRound = 0;
    $("#scores").hidden = true;
    hooks.showScreen("room");
    return renderLobby();
  }
  if (shownRound !== room.round) {
    shownRound = room.round;
    startPlay();
  }
  hooks.roomChanged?.();
  renderScores();
}

// ---------- lobby ----------

function renderLobby() {
  const { sets, scenes } = hooks.catalog();
  const set = sets.find((s) => s.id === room.board.board);
  const scene = scenes.find((s) => s.id === room.board.scene);
  const players = Object.entries(room.players || {}).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const isHost = room.host === pid();
  const joined = !!me();
  const started = !!room.round;
  $("#room-body").innerHTML = `
    <h1>Play together</h1>
    <p class="lede">Room <b class="code">${code}</b> · ${set?.title ?? "?"} · ${scene?.title ?? "?"} · first board ${room.board.seed}</p>
    <div class="board-card">
      ${
        started
          ? `<p>This match has already started. Ask for a new room.</p>`
          : joined
            ? `<p>${players.length === 1 ? "Waiting for friends. Share the link." : "Ready? The first one to tap Start starts it for everyone."}</p>`
            : `<label class="num">Your name <input id="name" maxlength="16" autocomplete="nickname" value="${esc(hooks.store.get("mp-name") || "")}"></label>
               <button class="primary" id="join" type="button">Join</button>`
      }
      <fieldset class="players"><legend>In the room (${players.length})</legend>
        ${players.map(([p, v]) => `<span class="${v.online === false ? "away" : ""}">${esc(v.name)}${p === room.host ? " <small>host</small>" : ""}</span>`).join("") || "<small>Nobody yet</small>"}
      </fieldset>
      <fieldset class="rounds"><legend>Rounds, best of</legend>
        ${[3, 5].map((n) => `<label><input type="radio" name="rounds" value="${n}" ${rounds() === n ? "checked" : ""} ${isHost && !started ? "" : "disabled"}><span>${n}</span></label>`).join("")}
      </fieldset>
      <p class="rules-note">Every round has a new place and a new thing to find. One hint each for the whole match.</p>
      <div class="go">
        <button type="button" id="room-share">Share link</button>
        <button class="primary" id="room-start" type="button" ${joined && !started ? "" : "disabled"}>Start</button>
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
  for (const r of document.querySelectorAll("input[name=rounds]")) r.addEventListener("change", () => mp.setRounds(code, Number(r.value)).catch(() => hooks.toast("Can't change that now")));
  $("#room-share").addEventListener("click", () => hooks.share(link(), `Momo Seek, room ${code}`));
  $("#room-start").addEventListener("click", () => mp.startRound(code, 1).catch(() => {}));
  $("#room-home").addEventListener("click", () => (location.hash = ""));
}

// ---------- a round ----------

function startPlay() {
  const round = room.round;
  const spec = plan()[round - 1];
  const myResult = room.results?.[round]?.[pid()];
  const goServer = room.startAt + COUNTDOWN_MS;
  const info = {
    round,
    rounds: rounds(),
    goAt: performance.now() + (goServer - mp.serverNow()),
    done: !!myResult,
    hintAllowed: () => hintAllowed(me()?.hint ? 1 : 0),
    useHint: () => mp.useHint(code, pid(), round).catch(() => {}),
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
  const out = roundOutcome(expectedPlayers(room.players, results), results);
  const played = [];
  for (let r = 1; r < round; r++) played.push(room.results?.[r] || {});
  if (out.complete) played.push(results);
  const status = matchStatus(rounds(), played, pids);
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
  let head = `Round ${round} of ${rounds()}`;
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
    ${out.complete && !status.over ? `<button class="primary" id="next-round">Next round</button>` : ""}
    <button id="scores-share">Share link</button>
    <button id="scores-home">Home</button>`;
  card.hidden = false;
  $("#next-round")?.addEventListener("click", () => mp.startRound(code, round + 1).catch(() => {}));
  $("#scores-share").addEventListener("click", () => hooks.share(link(), `Momo Seek, room ${code}`));
  $("#scores-home").addEventListener("click", () => (location.hash = ""));
}
