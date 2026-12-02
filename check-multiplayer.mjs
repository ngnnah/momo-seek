// Plays on the Firebase emulator with two phones. A competed best-of-3 with a level for each round
// (Little, Kid, Grown-up): the host makes a named game, a second player joins and taps Start, both
// clocks start together, rounds change place and thing, each player's one hint, scoreboards, the
// match ends and the Games list shows it. A cancelled game. A Just for fun match where the phones
// have different levels, hints are unlimited and nobody wins. Then tries the database rules directly.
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
// Its games (players Mia, Sam, Kim, Zed, Cy) then show in the public Games list: remove each after
// with `firebase database:remove /games/<name> --project momo-seek-game --force`.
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
const click = (page, sel) => page.$eval(sel, (e) => e.click()); // radios are drawn as pills: click them in the page
const icons = (page) => page.$$eval("#world .pin", (p) => p.length);
const within = (n, count) => n <= count && n >= count - 2;
const slug = (shown) => shown.toLowerCase().replace(/ /g, "-");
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
  const shown = await mia.$eval(".code", (e) => e.textContent);
  ok(/^[A-Z]+ [A-Z]+$/.test(shown), `game name looks wrong: ${shown}`);
  const code = slug(shown);
  ok((await mia.evaluate(() => location.hash)) === `#g/${code}`, "the game link is #g/<name>");
  // Home's level was Kid, so the game starts as Just for fun; this match is a competition with a level per round.
  ok((await mia.$eval("input[name=play][value=fun]", (i) => i.checked)) === true, "a Kid game doesn't start as Just for fun");
  await click(mia, "input[name=play][value=compete]");
  await mia.waitForFunction(() => document.querySelector("input[name=play][value=compete]").checked);
  await wait(300);
  for (const [n, l] of [[1, "little"], [2, "kid"], [3, "grown"]]) {
    await mia.select(`select[data-round="${n}"]`, l);
    await wait(400);
  }
  ok((await mia.evaluate(() => document.documentElement.scrollWidth)) <= 390, "lobby is wider than the phone");
  await mia.type("#name", "Mia");
  await mia.tap("#join");
  await mia.waitForSelector(".players span");
  ok((await mia.$eval("#room-start", (b) => b.disabled)) === false, "Start stays disabled after joining");

  const sam = await phone("sam");
  await sam.goto(`${base}#g/${code}`, { waitUntil: "networkidle0" });
  await sam.waitForSelector("#join", { timeout: 15000 });
  ok((await sam.$eval("#room-start", (b) => b.disabled)) === true, "a player who hasn't joined can tap Start");
  await sam.type("#name", "Sam");
  await sam.tap("#join");
  for (const p of [mia, sam]) await p.waitForFunction(() => document.querySelectorAll(".players span").length === 2, { timeout: 10000 });
  ok((await text(mia, ".players")).includes("Sam") && (await text(sam, ".players")).includes("Mia"), "the lobby doesn't list both players");
  ok((await sam.$eval("input[name=rounds][value='3']", (i) => i.disabled)) === true, "a guest can change the rounds");
  ok((await sam.$$eval(".levels-by-round select", (s) => s.map((x) => x.value + (x.disabled ? "!" : "")).join())) === "little!,kid!,grown!", "a guest doesn't see the host's levels, disabled");
  ok((await sam.$eval("input[name=play][value=compete]", (i) => i.checked && i.disabled)) === true, "a guest can change how to play");
  await mia.screenshot({ path: "out/mp-lobby.png" });

  // ---- the Games list on a third phone: the active game to join, and a typed name opens it ----
  const viewer = await phone("viewer");
  await viewer.goto(base, { waitUntil: "networkidle0" });
  await viewer.waitForSelector("#games ul.games li.active");
  ok((await text(viewer, "#games")).includes(shown) && (await text(viewer, "#games")).includes("Join"), "the Games list doesn't show the active game to join");
  await viewer.type("input[name=game]", shown.toLowerCase());
  await viewer.tap("#picker .primary");
  await viewer.waitForSelector(".code");
  ok((await text(viewer, ".code")) === shown, "a typed game name doesn't open its lobby");
  await viewer.close();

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
    const want = [["Little", 10], ["Kid", 40], ["Grown-up", 150]][round - 1];
    ok(tm.includes(`· ${want[0]} ·`), `round ${round}: the level isn't ${want[0]}: ${tm}`);
    for (const [who, p] of [["mia", mia], ["sam", sam]]) {
      await p.waitForFunction(() => document.querySelectorAll("#world .pin").length > 0);
      const n = await icons(p);
      ok(within(n, want[1]), `round ${round}: ${who} has ${n} icons, wanted about ${want[1]} (${want[0]})`);
    }
    ok((await text(mia, "#start-num")) === shown, `round ${round}: the start card doesn't show the game name`);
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
    ok(board.includes(`Round ${round} of 3 · ${want[0]}`) || board.includes("Match over"), `round ${round}: scoreboard heading: ${board.slice(0, 40)}`);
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
  ok(seen.map((s) => s.split(" · ").at(-2)).join() === "Little,Kid,Grown-up", `the levels by round: ${seen.map((s) => s.split(" · ").at(-2))}`);

  // Reload mid-match: Mia comes back to the same finished scoreboard, still herself.
  await mia.reload({ waitUntil: "networkidle0" });
  await mia.waitForSelector("#scores:not([hidden]) .score", { timeout: 10000 });
  ok((await text(mia, ".score")).includes("Mia (you)"), "a reload lost Mia's identity");

  // The finished match is in the Games list as completed, with its winner, and nothing is left to join.
  const list = await phone("list");
  await list.goto(base, { waitUntil: "networkidle0" });
  await list.waitForSelector("#games ul.games");
  await list.waitForFunction((n) => [...document.querySelectorAll("#games li.completed")].some((li) => li.textContent.includes(n) && li.textContent.includes("Mia won")), { timeout: 10000 }, shown);
  ok(!(await list.$("#games li.active")), "a finished game is still listed as active");
  ok(!(await text(list, "#games")).includes("Join a game"), "nothing should be left to join");
  await list.screenshot({ path: "out/mp-games.png" });

  // ---- a game its host cancels ----
  const hostC = await phone("hostC");
  await hostC.goto(base, { waitUntil: "networkidle0" });
  await hostC.tap("#together");
  await hostC.waitForSelector("#join", { timeout: 15000 });
  const cancelled = slug(await text(hostC, ".code"));
  await hostC.type("#name", "Cy");
  await hostC.tap("#join");
  await hostC.waitForSelector("#room-cancel");
  const guestC = await phone("guestC");
  await guestC.goto(`${base}#g/${cancelled}`, { waitUntil: "networkidle0" });
  await guestC.waitForSelector("#join");
  ok(!(await guestC.$("#room-cancel")), "a guest has a Cancel button");
  await hostC.tap("#room-cancel");
  await guestC.waitForFunction(() => document.querySelector("#room-body").textContent.includes("was cancelled"), { timeout: 10000 });
  ok((await guestC.$eval("#room-start", (b) => b.disabled)) === true, "Start works in a cancelled game");
  await list.reload({ waitUntil: "networkidle0" });
  await list.waitForSelector("#games li.cancelled");
  ok((await text(list, "#games li.cancelled")).includes("cancelled"), "the Games list doesn't mark the cancelled game");
  await hostC.close();
  await guestC.close();
  await list.close();

  // ---- Just for fun: two players with different levels, as many hints as they like, no winner ----
  const zed = await phone("zed");
  await zed.goto(base, { waitUntil: "networkidle0" });
  await zed.tap("#together");
  await zed.waitForSelector("#join", { timeout: 15000 });
  const funName = slug(await text(zed, ".code"));
  ok((await zed.$eval("input[name=play][value=fun]", (i) => i.checked)) === true, "a Kid game doesn't start as Just for fun");
  await zed.type("#name", "Zed");
  await zed.tap("#join");
  await zed.waitForSelector(".players span");
  const kim = await phone("kim");
  await kim.goto(`${base}#g/${funName}`, { waitUntil: "networkidle0" });
  await kim.waitForSelector("#join");
  await kim.type("#name", "Kim");
  await kim.tap("#join");
  for (const p of [zed, kim]) await p.waitForFunction(() => document.querySelectorAll(".players span").length === 2, { timeout: 10000 });
  ok((await kim.$$eval(".levels-by-round select", (s) => s.map((x) => x.value + (x.disabled ? "!" : "")).join())) === "kid,kid,kid", "a fun player doesn't start from the host's levels, editable");
  await wait(500);
  await kim.select('select[data-round="2"]', "little"); // Kim plays round 2 at Little; everything else follows the host's Kid
  await wait(600);
  await zed.waitForSelector("#room-start");
  ok((await zed.$$eval(".levels-by-round select", (s) => s.map((x) => x.value).join())) === "kid,kid,kid", "one player's levels changed the other's");
  await zed.tap("#room-start");
  const funWant = [["Kid", 40, 40], ["Kid", 40, 10], ["Kid", 40, 40]];
  for (let round = 1; round <= 3; round++) {
    for (const p of [zed, kim]) await p.waitForFunction((r) => /Round (\d) of 3/.exec(document.querySelector("#play-sub").textContent)?.[1] == r, { timeout: 15000 }, round);
    await Promise.all([live(zed), live(kim)]);
    const [tz, tk] = [await titles(zed), await titles(kim)];
    ok(tz.split(" | ")[0] === tk.split(" | ")[0] && tz.split(" · ")[1] === tk.split(" · ")[1], `fun round ${round}: the phones have a different thing or place: ${tz} vs ${tk}`);
    const [nz, nk] = [await icons(zed), await icons(kim)];
    ok(within(nz, funWant[round - 1][1]) && within(nk, funWant[round - 1][2]), `fun round ${round}: icons ${nz} and ${nk}, wanted ${funWant[round - 1][1]} and ${funWant[round - 1][2]}`);
    if (round === 2) ok(tk.includes("· Little ·") && tz.includes("· Kid ·"), `fun round 2: levels ${tz} / ${tk}`);
    if (round === 1) {
      for (let k = 0; k < 3; k++) {
        await zed.tap("#hint");
        await wait(450);
      }
      ok((await text(zed, "#hint")) === "Hint", "a fun hint button says it's spent");
      ok((await zed.$$eval(".hint-ring", (r) => r.length)) === 1, "a fun hint drew no ring");
    }
    await findIt(kim);
    await zed.waitForFunction((n) => document.querySelector("#toast") && !document.querySelector("#toast").hidden && document.querySelector("#toast").textContent.includes(n), { timeout: 5000 }, "Kim found it").catch(() => ok(false, `fun round ${round}: no cheer with Kim's name`));
    await wait(1500);
    await findIt(zed);
    for (const p of [zed, kim]) await p.waitForSelector("#scores:not([hidden]) .score", { timeout: 8000 });
    const board = await text(zed, "#scores");
    ok(/found it!/.test(board) && !/Wins|won|champion|wins the match/.test(board), `fun round ${round}: the scoreboard ranks or names a winner: ${board.slice(0, 120)}`);
    if (round < 3) {
      ok(board.includes(`Round ${round} of 3 · Kid`), `fun round ${round}: heading ${board.slice(0, 40)}`);
      await (round === 1 ? zed : kim).tap("#next-round");
    }
  }
  for (const p of [zed, kim]) {
    ok((await text(p, "#scores h2")).startsWith("All done"), "a fun match doesn't end after round 3");
    ok(!(await text(p, "#scores")).includes("champion") && !(await p.$("#next-round")), "a fun match shows a champion or another round");
  }
  const fun = await phone("fun");
  await fun.goto(base, { waitUntil: "networkidle0" });
  await fun.waitForFunction((n) => [...document.querySelectorAll("#games li.completed")].some((li) => li.textContent.includes(n.toUpperCase().replace("-", " ")) && li.textContent.includes("just for fun")), { timeout: 10000 }, funName).catch(() => ok(false, "a finished fun game isn't listed as just for fun"));
  await zed.screenshot({ path: "out/mp-fun-final.png" });
  await fun.close();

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
  const get = async (p, q = "") => (await fetch(`${B}/${p}.json${NS}${q}`)).status;
  const board = { board: "sushiro", scene: "street", level: "kid", seed: 4821 };
  const game = { created: T, board, mode: "together", status: "active", host: "host12345", rounds: 3, play: "compete" };
  const soloGame = { created: T, board, mode: "solo", status: "active", host: "host12345" };
  const rule = async (name, status, want) => ok(want ? status === 200 : status === 401, `rules: ${name}: got ${status}, wanted ${want ? "allowed" : "refused"}`);
  const G = "games/test-alpha";
  await rule("create a game", await put(G, game), true);
  await rule("overwrite a game", await put(G, game), false);
  await rule("a bad name", await put("games/zz", game), false);
  await rule("a name in capitals", await put("games/Test-Beta", game), false);
  await rule("a name of three words", await put("games/test-beta-gamma", game), false);
  await rule("outside /games", await put("other", 1), false);
  await rule("the old /rooms", await put("rooms/ZZZZ2", game), false);
  await rule("the root", await put("", { a: 1 }), false);
  await rule("list all games", await get("games"), false);
  await rule("list by another field", await get("games", `&orderBy=%22host%22&limitToLast=30`), false);
  await rule("list the latest 30 by created time", await get("games", `&orderBy=%22created%22&limitToLast=30`), true);
  await rule("list the latest 31", await get("games", `&orderBy=%22created%22&limitToLast=31`), false);
  await rule("read one game", await get(G), true);
  await rule("a made-up created time", await put("games/test-beta", { ...game, created: 1 }), false);
  await rule("an extra field in the game", await put("games/test-beta", { ...game, note: "x" }), false);
  await rule("rounds of 4", await put("games/test-beta", { ...game, rounds: 4 }), false);
  await rule("a together game without rounds", await put("games/test-beta", { ...game, rounds: undefined }), false);
  await rule("a together game without how to play", await put("games/test-beta", { ...game, play: undefined }), false);
  await rule("how to play: war", await put("games/test-beta", { ...game, play: "war" }), false);
  await rule("a game born completed", await put("games/test-beta", { ...game, status: "completed" }), false);
  await rule("a game born ended but active", await put("games/test-beta", { ...game, ended: T }), false);
  await rule("a mode that is neither", await put("games/test-beta", { ...game, mode: "duel" }), false);
  await rule("a board name with a space", await put("games/test-beta", { ...game, board: { ...board, board: "a b" } }), false);
  await rule("a solo game", await put("games/test-solo", soloGame), true);
  await rule("a fun game", await put("games/test-fun", { ...game, play: "fun" }), true);
  await rule("a player", await put(`${G}/players/p1abcdef`, { name: "Mia", online: true }, "PATCH"), true);
  await rule("a 17-letter name", await put(`${G}/players/p2abcdef`, { name: "x".repeat(17), online: true }, "PATCH"), false);
  await rule("an extra player field", await put(`${G}/players/p3abcdef`, { name: "x", online: true, email: "a@b" }, "PATCH"), false);
  await rule("rounds changed in the lobby", await put(`${G}/rounds`, 5), true);
  await rule("how to play changed in the lobby", await put(`${G}/play`, "fun"), true);
  await rule("a level for round 2", await put(`${G}/levels/2`, "little"), true);
  await rule("levels for all rounds at once", await put(`${G}/levels`, { 1: "little", 2: "kid", 3: "grown" }, "PATCH"), true);
  await rule("a made-up level", await put(`${G}/levels/1`, "giant"), false);
  await rule("a level for round 9", await put(`${G}/levels/9`, "kid"), false);
  await rule("a player's own level for round 2", await put(`${G}/players/p1abcdef/levels/2`, "little"), true);
  await rule("a player's made-up level", await put(`${G}/players/p1abcdef/levels/2`, "giant"), false);
  await rule("a result before the round starts", await put(`${G}/results/1/p1abcdef`, { ms: 1, misses: 0, hints: 0, at: T }), false);
  await rule("round 2 before round 1", await put(G, { round: 2, startAt: T }, "PATCH"), false);
  await rule("round 1 without a start time", await put(`${G}/round`, 1), false);
  await rule("start round 1", await put(G, { round: 1, startAt: T }, "PATCH"), true);
  await rule("start round 1 again (second tap)", await put(G, { round: 1, startAt: T }, "PATCH"), false);
  await rule("rounds changed after the start", await put(`${G}/rounds`, 3), false);
  await rule("how to play changed after the start", await put(`${G}/play`, "compete"), false);
  await rule("a level changed after the start", await put(`${G}/levels/1`, "expert"), false);
  await rule("levels changed after the start", await put(`${G}/levels`, { 2: "expert" }, "PATCH"), false);
  await rule("a player's level changed after the start", await put(`${G}/players/p1abcdef/levels/3`, "little"), false);
  await wait(300);
  await rule("a result", await put(`${G}/results/1/p1abcdef`, { ms: 100, misses: 0, hints: 0, at: T }), true);
  await rule("a result overwritten", await put(`${G}/results/1/p1abcdef`, { ms: 1, misses: 0, hints: 0, at: T }), false);
  await rule("a time longer than the round has run", await put(`${G}/results/1/p9abcdef`, { ms: 3000000, misses: 0, hints: 0, at: T }), false);
  await rule("a result for another round", await put(`${G}/results/2/p8abcdef`, { ms: 100, misses: 0, hints: 0, at: T }), false);
  await rule("a hint", await put(`${G}/players/p1abcdef/hint`, 1), true);
  await rule("a hint of 9", await put(`${G}/players/p1abcdef/hint`, 9), false);
  // status: active to completed or cancelled, once, with an end time
  await rule("an end time on an active game", await put(`${G}/ended`, T), false);
  await rule("a made-up status", await put(`${G}/status`, "paused"), false);
  await rule("complete with a winner", await put(G, { status: "completed", ended: T, winner: "Mia" }, "PATCH"), true);
  await rule("completed again", await put(G, { status: "cancelled", ended: T }, "PATCH"), false);
  await rule("completed back to active", await put(`${G}/status`, "active"), false);
  await rule("a winner of 41 letters", await put("games/test-fun", { status: "completed", ended: T, winner: "x".repeat(41) }, "PATCH"), false);
  await rule("a solo result of 'x' ms", await put("games/test-solo", { status: "completed", ended: T, result: { ms: "x", misses: 0, hints: 0 } }, "PATCH"), false);
  await rule("a solo result", await put("games/test-solo", { status: "completed", ended: T, result: { ms: 5000, misses: 1, hints: 0 } }, "PATCH"), true);
  await rule("a solo game cancelled after it completed", await put("games/test-solo/status", "cancelled"), false);
  await rule("cancel a fun game", await put("games/test-fun", { status: "cancelled", ended: T }, "PATCH"), true);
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
