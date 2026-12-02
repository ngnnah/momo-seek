// The database side of playing together: Firebase Realtime Database, loaded only when a room is
// opened, so solo play never touches it. The SDK comes from Google's CDN, as in the other games.
import { FIREBASE } from "./config.js";
import { newRoomCode } from "./match.js";

const SDK = "https://www.gstatic.com/firebasejs/10.8.0/";
let ctx = null;

// ?emulator=9000 on localhost talks to the local Firebase emulator (the browser check uses it).
export const emulatorPort = () => {
  const p = new URLSearchParams(location.search).get("emulator");
  return p && ["localhost", "127.0.0.1"].includes(location.hostname) ? Number(p) : 0;
};

export async function connect() {
  if (ctx) return ctx;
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

const roomRef = (code, path = "") => ctx.fb.ref(ctx.database, `rooms/${code}${path}`);

// A new room for a board; the code is retried if it's taken (the rules refuse an existing room).
export async function createRoom(spec, pid, rounds = 3) {
  await connect();
  for (let i = 0; i < 6; i++) {
    const code = newRoomCode();
    try {
      await ctx.fb.set(roomRef(code), {
        created: ctx.fb.serverTimestamp(),
        board: { board: spec.board, scene: spec.scene, level: spec.level, seed: spec.seed },
        rounds,
        host: pid,
      });
      return code;
    } catch {}
  }
  throw new Error("Couldn't make a room");
}

// Calls back with the room (or null when it's gone or older than a day) on every change.
export function watchRoom(code, cb) {
  return ctx.fb.onValue(
    roomRef(code),
    (s) => cb(s.val()),
    () => cb(null),
  );
}

// Joins with a name and shows as online until the phone disconnects; returns the stop function.
export function join(code, pid, name) {
  const player = roomRef(code, `/players/${pid}`);
  return ctx.fb.onValue(ctx.fb.ref(ctx.database, ".info/connected"), (s) => {
    if (!s.val()) return;
    ctx.fb.onDisconnect(ctx.fb.child(player, "online")).set(false).catch(() => {});
    ctx.fb.update(player, { name, online: true }).catch(() => {});
  });
}

export const setRounds = (code, n) => ctx.fb.set(roomRef(code, "/rounds"), n);
// The first phone to write round n wins; the rules refuse the others.
export const startRound = (code, n) => ctx.fb.update(roomRef(code), { round: n, startAt: ctx.fb.serverTimestamp() });
export const submit = (code, round, pid, r) =>
  ctx.fb.set(roomRef(code, `/results/${round}/${pid}`), { ms: Math.round(r.ms), misses: r.misses, hints: r.hints, at: ctx.fb.serverTimestamp() });
export const useHint = (code, pid, round) => ctx.fb.set(roomRef(code, `/players/${pid}/hint`), round);
