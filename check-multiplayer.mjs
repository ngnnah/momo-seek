// Plays a best-of-3 match with two phones on the Firebase emulator: host makes a room, a second
// player joins and taps Start, both clocks start together, rounds change place and thing, each
// player's one hint, scoreboards, the match ends. Then tries the database rules directly.
// Usage: firebase emulators:exec --only database --project momo-seek-game "node check-multiplayer.mjs"
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { mkdirSync } from "node:fs";

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = Number(process.env.EMULATOR_PORT || 9000);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^\/+/, "") || "index.html";
  try {
    res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" }).end(await readFile(join(process.cwd(), path)));
  } catch {
    res.writeHead(404).end();
  }
}).listen(8766);
// With a URL (node check-multiplayer.mjs https://ngnnah.github.io/momo-seek/) it plays on the live
// site and its real database instead, and skips the rule checks, which write straight to the emulator.
const LIVE = process.argv[2];
const base = LIVE ? `${LIVE.replace(/\/?$/, "/")}?` : `http://localhost:8766/?emulator=${PORT}`;
mkdirSync("out", { recursive: true });

const problems = [];
const ok = (cond, msg) => cond || problems.push(msg);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: process.env.CI ? ["--no-sandbox"] : [] });

async function phone(name) {
  const ctx = await browser.createBrowserContext(); // its own storage: its own player id
  const page = await ctx.newPage();
  await page.emulate({
    viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });
  page.on("console", (m) => m.type() === "error" && problems.push(`${name} console: ${m.text()}`));
  page.on("pageerror", (e) => problems.push(`${name} page error: ${e.message}`));
  return page;
}
const text = (page, sel) => page.$eval(sel, (e) => e.textContent.trim());
const visibleTarget = (page) =>
  page.evaluate(() => {
    const f = document.querySelector("#field").getBoundingClientRect();
    const el = document.querySelector(".pin[data-target]");
    const r = el.getBoundingClientRect();
    for (let i = 1; i < 6; i++)
      for (let j = 1; j < 6; j++) {
        const x = r.x + (r.width * i) / 6, y = r.y + (r.height * j) / 6;
        if (x < f.x || x > f.right || y < f.y || y > f.bottom || (x > f.right - 60 && y > f.bottom - 120)) continue;
        if (document.elementsFromPoint(x, y).find((e) => e.classList?.contains("pin")) === el) return { x, y };
      }
    return null;
  });
async function findIt(page) {
  let t = await visibleTarget(page);
  for (let k = 0; !t && k < 5; k++) {
    await page.tap("#zoom-out");
    await wait(400);
    t = await visibleTarget(page);
  }
  if (!t) return problems.push("the target isn't visible anywhere on screen");
  await page.touchscreen.tap(t.x, t.y);
}
// Waits until the board is live: the card has gone and the clock runs.
const live = (page) => page.waitForSelector("#start[hidden]", { timeout: 15000 }).then(() => page.waitForSelector("body[data-screen=play]"));
const titles = (page) => page.evaluate(() => `${document.querySelector("#play-title").textContent} | ${document.querySelector("#play-sub").textContent}`);

try {
  // ---- the lobby ----
  const mia = await phone("mia");
  await mia.goto(base, { waitUntil: "networkidle0" });
  await mia.tap("#together");
  await mia.waitForSelector("#join", { timeout: 15000 });
  const code = await mia.$eval(".code", (e) => e.textContent);
  ok(/^[A-HJ-NP-Z2-9]{5}$/.test(code), `room code looks wrong: ${code}`);
  ok((await mia.evaluate(() => document.documentElement.scrollWidth)) <= 390, "lobby is wider than the phone");
  await mia.type("#name", "Mia");
  await mia.tap("#join");
  await mia.waitForSelector(".players span");
  ok((await mia.$eval("#room-start", (b) => b.disabled)) === false, "Start stays disabled after joining");

  const sam = await phone("sam");
  await sam.goto(`${base}#room/${code}`, { waitUntil: "networkidle0" });
  await sam.waitForSelector("#join", { timeout: 15000 });
  ok((await sam.$eval("#room-start", (b) => b.disabled)) === true, "a player who hasn't joined can tap Start");
  await sam.type("#name", "Sam");
  await sam.tap("#join");
  for (const p of [mia, sam]) await p.waitForFunction(() => document.querySelectorAll(".players span").length === 2, { timeout: 10000 });
  ok((await text(mia, ".players")).includes("Sam") && (await text(sam, ".players")).includes("Mia"), "the lobby doesn't list both players");
  ok((await sam.$eval("input[name=rounds][value='3']", (i) => i.disabled)) === true, "a guest can change the rounds");
  await mia.screenshot({ path: "out/mp-lobby.png" });

  // ---- three rounds: Mia wins 1, Sam wins 2, Mia wins 3 ----
  const winners = ["mia", "sam", "mia"];
  const seen = [];
  await sam.tap("#room-start"); // the second player starts it for everyone
  for (let round = 1; round <= 3; round++) {
    for (const p of [mia, sam]) await p.waitForFunction((r) => /Round (\d) of 3/.exec(document.querySelector("#play-sub").textContent)?.[1] == r, { timeout: 15000 }, round);
    for (const p of [mia, sam]) await p.waitForSelector("#start-count:not([hidden])").catch(() => {}); // the countdown, if still on
    await mia.screenshot({ path: `out/mp-round${round}-countdown.png` });
    await Promise.all([live(mia), live(sam)]);
    const [tm, ts] = [await titles(mia), await titles(sam)];
    ok(tm === ts, `round ${round}: the phones have different boards: ${tm} vs ${ts}`);
    seen.push(tm);
    const [clockA, clockB] = [await text(mia, "#clock"), await text(sam, "#clock")];
    await wait(1200);
    ok((await text(mia, "#clock")) !== clockA || (await text(sam, "#clock")) !== clockB, `round ${round}: a clock isn't running`);
    // Both phones' clocks agree (within a second) since both count from the room's start time.
    const [a, b] = await Promise.all([text(mia, "#clock"), text(sam, "#clock")]);
    const secs = (s) => Number(s.split(":")[0]) * 60 + Number(s.split(":")[1]);
    ok(Math.abs(secs(a) - secs(b)) <= 1, `round ${round}: clocks differ, ${a} vs ${b}`);

    if (round === 1) {
      // Sam uses his one hint now; it costs him 5 s, so Mia wins even if Sam taps first.
      ok((await text(sam, "#hint")) === "Hint", "the hint button starts spent");
      await sam.tap("#hint");
      await wait(500);
      ok((await text(sam, "#hint")) === "Hint used", "Sam's hint button doesn't show it's spent");
      ok((await text(mia, "#hint")) === "Hint", "Mia's hint button changed when Sam used his");
    }
    if (round === 2) {
      // Sam has none left: a second hint does nothing and is not counted.
      ok((await text(sam, "#hint")) === "Hint used", "Sam's spent hint came back in round 2");
      await sam.tap("#hint");
      await wait(300);
      ok(!(await sam.$(".hint-ring")), "a second hint drew a ring");
    }
    const [first, second] = winners[round - 1] === "mia" ? [mia, sam] : [sam, mia];
    if (round === 1) {
      await findIt(sam); // Sam is fastest by the clock, but he used a hint
      await wait(1500);
      await findIt(mia);
    } else {
      await findIt(first);
      await wait(1500);
      await findIt(second);
    }
    for (const p of [mia, sam]) await p.waitForSelector("#scores:not([hidden]) .score", { timeout: 8000 });
    const rows = await mia.$$eval(".score tr:not(:first-child)", (r) => r.map((x) => x.textContent));
    ok(rows.length === 2, `round ${round}: scoreboard has ${rows.length} rows`);
    const board = await text(mia, "#scores");
    ok(board.includes(`Round ${round} of 3`) || board.includes("Match over"), `round ${round}: scoreboard heading: ${board.slice(0, 40)}`);
    if (round >= 1) ok((await text(mia, ".score")).includes("hint used"), `round ${round}: the scoreboard doesn't show who used a hint`);
    await mia.screenshot({ path: `out/mp-round${round}-scores.png` });
    console.log(`round ${round}: ${tm}; scoreboard: ${rows.join(" / ")}`);
    if (round < 3) {
      ok(await mia.$("#next-round"), `round ${round}: no Next round button`);
      await (round === 1 ? mia : sam).tap("#next-round");
    }
  }
  // The match is over: Mia won rounds 1 and 3.
  for (const p of [mia, sam]) {
    ok((await text(p, "#scores h2")) === "Match over", "the match didn't end after round 3");
    ok((await text(p, "#scores")).includes("Mia wins the match"), `wrong champion: ${(await text(p, "#scores")).slice(0, 80)}`);
    ok(!(await p.$("#next-round")), "Next round shows after the match");
  }
  await mia.screenshot({ path: "out/mp-final.png" });
  // Best of 3 never repeats a place or a thing to find, and the level stays.
  const sets = seen.map((s) => s.split(" | ")[0]);
  const scenes = seen.map((s) => s.split(" | ")[1].split(" · ").at(-3));
  ok(new Set(sets).size === 3, `a thing to find repeated: ${sets}`);
  ok(new Set(scenes).size === 3, `a place repeated: ${scenes}`);
  ok(seen.every((s) => s.includes("Kid")), "the level changed");

  // Reload mid-match: Mia comes back to the same finished scoreboard, still herself.
  await mia.reload({ waitUntil: "networkidle0" });
  await mia.waitForSelector("#scores:not([hidden]) .score", { timeout: 10000 });
  ok((await text(mia, ".score")).includes("Mia (you)"), "a reload lost Mia's identity");

  // ---- solo play is untouched ----
  const solo = await phone("solo");
  await solo.goto(`http://localhost:8766/#sushiro/street/kid/4821`, { waitUntil: "networkidle0" });
  await solo.waitForSelector("#start:not([hidden])");
  ok((await solo.$("#giveup:not([hidden])")) === null, "solo shows Give up");
  ok((await text(solo, "#start-btn")) === "Tap to start", "solo start button changed");
  await solo.tap("#start-btn");
  await solo.tap("#hint");
  await solo.tap("#hint");
  await solo.tap("#hint");
  ok((await solo.$$eval(".hint-ring", (r) => r.length)) === 1 && (await text(solo, "#hint")) === "Hint", "solo hints changed");
  ok(!(await solo.$eval("#find-icon", (i) => !i.naturalWidth)), "solo board icon missing");

  // ---- database rules, straight at the emulator ----
  if (LIVE) throw "live"; // no rule checks against the real database
  const B = `http://127.0.0.1:${PORT}`, NS = "?ns=momo-seek-game-default-rtdb";
  const T = { ".sv": "timestamp" };
  const put = async (p, v, m = "PUT") => (await fetch(`${B}/${p}.json${NS}`, { method: m, body: JSON.stringify(v) })).status;
  const get = async (p) => (await fetch(`${B}/${p}.json${NS}`)).status;
  const room = { created: T, board: { board: "sushiro", scene: "street", level: "kid", seed: 4821 }, rounds: 3, host: "host12345" };
  const rule = async (name, status, want) => ok(want ? status === 200 : status === 401, `rules: ${name}: got ${status}, wanted ${want ? "allowed" : "refused"}`);
  await rule("create a room", await put("rooms/ZZZZ2", room), true);
  await rule("overwrite a room", await put("rooms/ZZZZ2", room), false);
  await rule("a bad code", await put("rooms/zz", room), false);
  await rule("outside /rooms", await put("other", 1), false);
  await rule("the root", await put("", { a: 1 }), false);
  await rule("list all rooms", await get("rooms"), false);
  await rule("read one room", await get("rooms/ZZZZ2"), true);
  await rule("a made-up created time", await put("rooms/ZZZZ3", { ...room, created: 1 }), false);
  await rule("an extra field in the room", await put("rooms/ZZZZ4", { ...room, note: "x" }), false);
  await rule("rounds of 4", await put("rooms/ZZZZ5", { ...room, rounds: 4 }), false);
  await rule("a board name with a space", await put("rooms/ZZZZ6", { ...room, board: { ...room.board, board: "a b" } }), false);
  await rule("a player", await put("rooms/ZZZZ2/players/p1abcdef", { name: "Mia", online: true }), true);
  await rule("a 17-letter name", await put("rooms/ZZZZ2/players/p2abcdef", { name: "x".repeat(17), online: true }), false);
  await rule("an extra player field", await put("rooms/ZZZZ2/players/p3abcdef", { name: "x", online: true, email: "a@b" }), false);
  await rule("rounds changed in the lobby", await put("rooms/ZZZZ2/rounds", 5), true);
  await rule("a result before the round starts", await put("rooms/ZZZZ2/results/1/p1abcdef", { ms: 1, misses: 0, hints: 0, at: T }), false);
  await rule("round 2 before round 1", await put("rooms/ZZZZ2", { round: 2, startAt: T }, "PATCH"), false);
  await rule("round 1 without a start time", await put("rooms/ZZZZ2/round", 1), false);
  await rule("start round 1", await put("rooms/ZZZZ2", { round: 1, startAt: T }, "PATCH"), true);
  await rule("start round 1 again (second tap)", await put("rooms/ZZZZ2", { round: 1, startAt: T }, "PATCH"), false);
  await rule("rounds changed after the start", await put("rooms/ZZZZ2/rounds", 3), false);
  await wait(300);
  await rule("a result", await put("rooms/ZZZZ2/results/1/p1abcdef", { ms: 100, misses: 0, hints: 0, at: T }), true);
  await rule("a result overwritten", await put("rooms/ZZZZ2/results/1/p1abcdef", { ms: 1, misses: 0, hints: 0, at: T }), false);
  await rule("a time longer than the round has run", await put("rooms/ZZZZ2/results/1/p9abcdef", { ms: 3000000, misses: 0, hints: 0, at: T }), false);
  await rule("a result for another round", await put("rooms/ZZZZ2/results/2/p8abcdef", { ms: 100, misses: 0, hints: 0, at: T }), false);
  await rule("a hint", await put("rooms/ZZZZ2/players/p1abcdef/hint", 1), true);
  await rule("a hint of 9", await put("rooms/ZZZZ2/players/p1abcdef/hint", 9), false);
} catch (e) {
  if (e !== "live") throw e;
} finally {
  await browser.close();
  server.close();
}
if (problems.length) {
  console.log("PROBLEMS\n" + problems.join("\n"));
  process.exit(1);
}
console.log("all good");
