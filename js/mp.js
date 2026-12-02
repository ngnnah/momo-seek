// The database side of games: Firebase Realtime Database, one record per game keyed by its name
// (/games/happy-peach). Loaded only when a game is made or opened, or the Games list shows, so a
// board link never waits for it. The SDK comes from Google's CDN, as in the other games.
import { FIREBASE } from "./config.js";
import { newGameName } from "./names.js";
import { LIST_SIZE } from "./games.js";

const SDK = "https://www.gstatic.com/firebasejs/10.8.0/";
let ctx = null;

const onLocalhost = () => ["localhost", "127.0.0.1"].includes(location.hostname);
// ?emulator=9000 on localhost talks to the local Firebase emulator (the browser checks use it).
export const emulatorPort = () => {
  const p = new URLSearchParams(location.search).get("emulator");
  return p && onLocalhost() ? Number(p) : 0;
};
// ?offline on localhost pretends the database can't be reached (the browser checks use it).
const offline = () => onLocalhost() && new URLSearchParams(location.search).has("offline");

export async function connect() {
  if (ctx) return ctx;
  if (offline()) throw new Error("offline");
  const [{ initializeApp }, fb] = await Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-database.js")]);
  const database = fb.getDatabase(initializeApp({ databaseURL: FIREBASE.databaseURL }));
  const port = emulatorPort();
  if (port) fb.connectDatabaseEmulator(database, "127.0.0.1", port);
  ctx = { fb, database, offset: 0 };
  fb.onValue(fb.ref(database, ".info/serverTimeOffset"), (s) => (ctx.offset = s.val() || 0));
  return ctx;
}

// The clock all phones share: this phone's clock corrected by the database's offset.
export const serverNow = () => Date.now() + (ctx?.offset || 0);

// Gives up on a database that doesn't answer, so solo play never waits on the network.
export const within = (ms, p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

const gameRef = (name, path = "") => ctx.fb.ref(ctx.database, `games/${name}${path}`);

// A new game: solo or together. The name is retried if it's taken (the rules refuse an existing game).
export async function createGame(spec, pid, { mode = "solo", rounds = 3, play = "compete" } = {}) {
  await connect();
  for (let i = 0; i < 8; i++) {
    const name = newGameName();
    try {
      await ctx.fb.set(gameRef(name), {
        created: ctx.fb.serverTimestamp(),
        board: { board: spec.board, scene: spec.scene, level: spec.level, seed: spec.seed },
        mode,
        status: "active",
        host: pid,
        ...(mode === "together" ? { rounds, play } : {}),
      });
      return name;
    } catch {}
  }
  throw new Error("Couldn't make a game");
}

// One look at a game (null when there is none).
export async function getGame(name) {
  await connect();
  return (await ctx.fb.get(gameRef(name))).val();
}

// The latest games by created time, as { name: game }.
export async function recentGames() {
  await connect();
  const { fb } = ctx;
  const s = await fb.get(fb.query(fb.ref(ctx.database, "games"), fb.orderByChild("created"), fb.limitToLast(LIST_SIZE)));
  return s.val() || {};
}

// Calls back with the game (or null when there is none) on every change.
export function watchGame(name, cb) {
  return ctx.fb.onValue(
    gameRef(name),
    (s) => cb(s.val()),
    () => cb(null),
  );
}

// Joins with a name and shows as online until the phone disconnects; returns the stop function.
export function join(name, pid, who) {
  const player = gameRef(name, `/players/${pid}`);
  return ctx.fb.onValue(ctx.fb.ref(ctx.database, ".info/connected"), (s) => {
    if (!s.val()) return;
    ctx.fb.onDisconnect(ctx.fb.child(player, "online")).set(false).catch(() => {});
    ctx.fb.update(player, { name: who, online: true }).catch(() => {});
  });
}

// Settings the host (or, for levels in a fun game, each player) can change until the first Start.
export const setRounds = (name, n) => ctx.fb.set(gameRef(name, "/rounds"), n);
export const setPlay = (name, play) => ctx.fb.set(gameRef(name, "/play"), play);
// Levels are { round: level }, the rounds being changed.
export const setLevels = (name, levels) => ctx.fb.update(gameRef(name, "/levels"), levels);
export const setMyLevels = (name, pid, levels) => ctx.fb.update(gameRef(name, `/players/${pid}/levels`), levels);

// The first phone to write round n wins; the rules refuse the others.
export const startRound = (name, n) => ctx.fb.update(gameRef(name), { round: n, startAt: ctx.fb.serverTimestamp() });
export const submit = (name, round, pid, r) =>
  ctx.fb.set(gameRef(name, `/results/${round}/${pid}`), { ms: Math.round(r.ms), misses: r.misses, hints: r.hints, at: ctx.fb.serverTimestamp() });
export const useHint = (name, pid, round) => ctx.fb.set(gameRef(name, `/players/${pid}/hint`), round);

// Ends a game once: completed (with a winner's names, or a solo result) or cancelled. The rules let
// only an active game change, so the second phone to try is refused and nothing changes.
export const endGame = (name, status, extra = {}) => ctx.fb.update(gameRef(name), { status, ended: ctx.fb.serverTimestamp(), ...extra });
export const finishSolo = (name, r) => endGame(name, "completed", { result: { ms: Math.round(r.ms), misses: r.misses, hints: r.hints } });
