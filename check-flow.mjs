// Game-flow check on an emulated phone: home -> play -> start -> miss -> hint -> win -> new board,
// Back/forward, reload, typed board numbers, bad links, Find peek, stale timers, console errors.
// Usage: node check-flow.mjs   (serves this folder on port 8766; CHROME=... overrides the browser)
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^\/+/, "") || "index.html";
  try {
    res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" }).end(await readFile(join(process.cwd(), path)));
  } catch {
    res.writeHead(404).end();
  }
}).listen(8766);
const base = "http://localhost:8766/";

const problems = [];
const ok = (cond, msg) => {
  if (!cond) problems.push(msg);
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: process.env.CI ? ["--no-sandbox"] : [] });

async function phone(opts = {}) {
  const page = await browser.newPage();
  await page.emulate({
    viewport: { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });
  page.errors = [];
  page.on("console", (m) => m.type() === "error" && page.errors.push(`console: ${m.text()}`));
  page.on("pageerror", (e) => page.errors.push(`page error: ${e.message}`));
  page.on("response", (r) => r.status() >= 400 && page.errors.push(`${r.status()}: ${r.url()}`));
  if (opts.hold) {
    await page.setCacheEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", (r) => (opts.hold.test(r.url()) ? setTimeout(() => r.continue(), opts.ms) : r.continue()));
  }
  return page;
}
const state = (page) =>
  page.evaluate(() => ({
    hash: location.hash,
    screen: document.body.dataset.screen,
    clock: document.querySelector("#clock").textContent,
    startShown: !document.querySelector("#start").hidden,
    foundShown: !document.querySelector("#found").hidden,
    toast: document.querySelector("#toast").hidden ? "" : document.querySelector("#toast").textContent,
    sub: document.querySelector("#play-sub").textContent,
    pins: [...document.querySelectorAll("#world .pin")].map((p) => `${p.style.left},${p.style.top},${p.firstChild.getAttribute("src")}`).join("|"),
  }));
const ready = (page) => page.waitForFunction(() => document.body.dataset.screen === "play" && document.querySelectorAll("#world .pin").length > 0);
const onTarget = (page) =>
  page.evaluate(() => {
    const r = document.querySelector(".pin[data-target]").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
async function winRound(page) {
  // Zoom out fully so the target is on screen, then tap its centre (nothing may cover it: clear > 1 on kid).
  await page.evaluate(() => document.querySelector("#world").scrollIntoView());
  let t = await onTarget(page);
  const f = await page.$eval("#field", (e) => JSON.parse(JSON.stringify(e.getBoundingClientRect())));
  for (let k = 0; k < 4 && (t.y < f.top || t.y > f.bottom || t.x < f.left || t.x > f.right); k++) {
    await page.tap("#zoom-out");
    await sleep(400);
    t = await onTarget(page);
  }
  await page.touchscreen.tap(t.x, t.y);
}
const found = (page) => page.waitForSelector("#found:not([hidden])", { timeout: 3000 }).then(() => true, () => false);

try {
  // 1. Main round: home -> Play -> start -> miss -> hint -> win -> New board -> Home.
  {
    const page = await phone();
    await page.goto(base, { waitUntil: "networkidle0" });
    let s = await state(page);
    ok(s.screen === "home", "opens on the home picker");
    await page.evaluate(() => {
      for (const [n, v] of [["set", "sushiro"], ["scene", "street"], ["level", "little"]]) document.querySelector(`input[name=${n}][value=${v}]`).checked = true;
      document.querySelector("input[name=seed]").value = "4821";
    });
    await page.tap("#picker .primary");
    await ready(page);
    s = await state(page);
    ok(s.hash === "#sushiro/street/little/4821", `typed board number gives the expected hash (${s.hash})`);
    ok(s.startShown && s.clock === "0:00", "start card shows, clock at 0:00");
    const first = s.pins;
    await page.tap("#start-btn");
    await sleep(1400);
    s = await state(page);
    ok(!s.startShown && s.clock !== "0:00", `clock runs after start (${s.clock})`);

    // A tap far from the target is a miss after the double-tap wait; two taps inside 320 ms count once.
    const far = await page.evaluate(() => {
      const t = document.querySelector(".pin[data-target]").getBoundingClientRect();
      const f = document.querySelector("#field").getBoundingClientRect();
      return { x: t.x > f.x + f.width / 2 ? f.x + 15 : f.right - 80, y: t.y > f.y + f.height / 2 ? f.y + 15 : f.bottom - 15 };
    });
    await page.touchscreen.tap(far.x, far.y);
    await sleep(500);
    await page.tap("#hint");
    await sleep(400);
    ok((await page.$(".hint-ring")) !== null, "hint draws a ring");
    await page.tap("#hint");
    await sleep(400);
    ok((await page.$$(".hint-ring")).length === 1, "a second hint moves the one ring");
    await winRound(page);
    ok(await found(page), "tapping the target wins");
    const stats = await page.$eval("#found-stats", (e) => e.textContent);
    ok(/1 miss · 2 hints$/.test(stats) || /· 1 miss · 2 hints/.test(stats), `stats read "${stats}"`);
    ok((await page.$(".hint-ring")) === null, "hint ring is gone after the win");

    await page.tap("#again");
    await page.waitForFunction(() => location.hash !== "#sushiro/street/little/4821" && document.querySelector("#start:not([hidden])") && document.querySelector("#start-btn").textContent !== "Loading…");
    await ready(page);
    s = await state(page);
    ok(/^#sushiro\/street\/little\/\d+$/.test(s.hash) && s.hash !== "#sushiro/street/little/4821", `New board: new seed, same set/scene/level (${s.hash})`);
    ok(s.startShown && !s.foundShown && s.clock === "0:00", "New board: start card, Found card hidden, clock reset");
    ok(s.pins !== first, "New board: a different layout");
    await page.tap("#start-btn");
    await sleep(1300);
    ok((await state(page)).clock !== "0:00", "clock runs on the new board");

    // Found -> Home -> picker remembers the last picks.
    await winRound(page);
    ok(await found(page), "wins the second board");
    await page.tap("#found-home");
    await page.waitForFunction(() => document.body.dataset.screen === "home");
    const picks = await page.evaluate(() => ["set", "scene", "level"].map((n) => document.querySelector(`input[name=${n}]:checked`).value).join("/"));
    ok(picks === "sushiro/street/little", `home remembers the last picks (${picks})`);
    ok(page.errors.length === 0, `no console errors in the main round: ${page.errors.join("; ")}`);
    await page.close();
  }

  // 2. Back and forward, reload, Find peek.
  {
    const page = await phone();
    await page.goto(base, { waitUntil: "networkidle0" });
    await page.evaluate(() => (location.hash = "#camping/field/kid/777"));
    await ready(page);
    const laid = (await state(page)).pins;
    await page.reload({ waitUntil: "networkidle0" });
    await ready(page);
    ok((await state(page)).pins === laid, "reload on a board gives identical pin positions");
    ok((await state(page)).startShown, "reload shows the start card again");

    await page.tap("#start-btn");
    await sleep(1300);
    const c1 = (await state(page)).clock;
    await page.tap("#find");
    await sleep(1100);
    let s = await state(page);
    ok(s.startShown && s.clock !== c1, `Find peeks and the clock keeps running (${c1} -> ${s.clock})`);
    await page.tap("#start-btn");
    await sleep(300);
    s = await state(page);
    ok(!s.startShown && s.clock !== "0:00" && s.clock !== "0:01", `leaving the peek doesn't restart the clock (${s.clock})`);

    await page.goBack();
    await page.waitForFunction(() => document.body.dataset.screen === "home").catch(() => {});
    s = await state(page);
    ok(s.screen === "home" || s.hash === "", "Back from a board reaches home");
    await page.goForward();
    await ready(page);
    s = await state(page);
    ok(s.hash === "#camping/field/kid/777" && s.pins === laid && s.startShown && s.clock === "0:00", "Forward returns to the same board with a fresh start card and clock");
    ok(page.errors.length === 0, `no console errors in back/forward/reload: ${page.errors.join("; ")}`);
    await page.close();
  }

  // 3. Bad and old links.
  {
    const page = await phone();
    await page.goto(`${base}#nonesuch/street/kid/5`, { waitUntil: "networkidle0" });
    await page.waitForFunction(() => document.body.dataset.screen === "home");
    let s = await state(page);
    ok(s.hash === "" && /isn't here/.test(s.toast), `unknown set: toast and home (${JSON.stringify(s.toast)})`);
    await page.goto(`${base}#sushiro/nowhere/kid/5`, { waitUntil: "networkidle0" });
    await page.waitForFunction(() => document.body.dataset.screen === "home");
    s = await state(page);
    ok(/isn't here/.test(s.toast), "unknown scene: toast and home");
    for (const bad of ["#sushiro/street/giant/5", "#garbage", "#sushiro/street/kid/abc"]) {
      await page.goto(`${base}${bad}`, { waitUntil: "networkidle0" });
      ok((await state(page)).screen === "home", `malformed link ${bad} lands on home`);
    }
    ok(page.errors.length === 0, `no console errors on bad links: ${page.errors.join("; ")}`);
    await page.close();
  }

  // 4. A board that hasn't drawn yet: Start and Hint must not crash or start a clock over nothing.
  {
    const page = await phone({ hold: /castle-park-\d\.webp/, ms: 1500 });
    await page.goto(base, { waitUntil: "networkidle0" });
    await page.evaluate(() => (location.hash = "#find-dad/castle-park/kid/1111"));
    await page.waitForFunction(() => !document.querySelector("#start").hidden);
    await page.tap("#start-btn");
    await page.tap("#hint");
    await sleep(2500);
    ok(page.errors.length === 0, `Start + Hint before the board has drawn raise no error: ${page.errors.join("; ")}`);
    await page.close();
  }

  // 5. Winning then leaving within the Found card's delay must not show it on the next board.
  {
    const page = await phone();
    await page.goto(`${base}#sushiro/street/little/4821`, { waitUntil: "networkidle0" });
    await ready(page);
    await page.tap("#start-btn");
    await winRound(page);
    await page.evaluate(() => (location.hash = "#camping/field/kid/9"));
    await ready(page);
    await sleep(1200);
    ok(!(await state(page)).foundShown, "a win's Found card doesn't pop up on the board opened right after it");
    await page.close();
  }

  // 6. Every set and every scene, at every level, loads: no broken images, one target pin, the right count.
  {
    const page = await phone();
    await page.goto(base, { waitUntil: "networkidle0" });
    const { sets, scenes, levels } = await page.evaluate(async () => {
      const c = await (await fetch("catalog.json")).json();
      const { LEVELS } = await import("./js/layout.js");
      return { sets: c.sets.map((t) => t.id), scenes: c.scenes.map((t) => t.id), levels: Object.fromEntries(Object.entries(LEVELS).map(([k, v]) => [k, v.count])) };
    });
    let n = 0;
    const bad = [];
    for (let i = 0; i < Math.max(sets.length, scenes.length); i++) {
      for (const [level, count] of Object.entries(levels)) {
        const [set, scene] = [sets[i % sets.length], scenes[(i + Object.keys(levels).indexOf(level)) % scenes.length]];
        const seed = 2000 + ++n;
        await page.evaluate((h) => (location.hash = h), `#${set}/${scene}/${level}/${seed}`);
        await page.waitForFunction((seed) => document.querySelector("#play-sub").textContent.endsWith(`board ${seed}`) && document.querySelectorAll("#world .pin").length > 0, { timeout: 15000 }, seed);
        await page.waitForFunction(() => [...document.querySelectorAll("#world img")].every((i) => i.complete), { timeout: 15000 });
        const r = await page.evaluate(() => ({
          broken: [...document.querySelectorAll("#world img")].filter((i) => !i.naturalWidth).length,
          targets: document.querySelectorAll("#world .pin[data-target]").length,
          pins: document.querySelectorAll("#world .pin").length,
        }));
        const tag = `${set}/${scene}/${level}`;
        if (r.broken || r.targets !== 1 || r.pins > count || r.pins < count - 2) bad.push(`${tag}: ${JSON.stringify(r)}`);
      }
    }
    ok(bad.length === 0, `${n} set/scene/level boards load with one target and no broken images ${bad.join("; ")}`);
    ok(page.errors.length === 0, `no console errors in the sweep: ${page.errors.slice(0, 3).join("; ")}`);
    await page.close();
  }

  // 7. Zoom limits, reset between boards, Hint brings its ring into view.
  {
    const page = await phone();
    const scale = () => page.$eval("#world", (w) => Number(/scale\(([\d.]+)\)/.exec(w.style.transform)[1]));
    await page.goto(`${base}#sushiro/street/kid/4821`, { waitUntil: "networkidle0" });
    await ready(page);
    await page.tap("#start-btn");
    const s0 = await scale();
    for (let k = 0; k < 8; k++) {
      await page.tap("#zoom-in");
      await sleep(350);
    }
    const sMax = await scale();
    ok(sMax <= 6.0001 && sMax > s0, `zoom in stops at the maximum (${s0} -> ${sMax})`);
    for (let k = 0; k < 12; k++) {
      await page.tap("#zoom-out");
      await sleep(350);
    }
    const sMin = await scale();
    ok(sMin >= 0.1 && Math.abs(sMin - s0) < 1e-3, `zoom out stops at the whole board (${sMin} vs start ${s0})`);
    await page.tap("#zoom-in");
    await sleep(350);
    await page.evaluate(() => (location.hash = "#camping/field/kid/778"));
    await ready(page);
    ok(Math.abs((await scale()) - s0) < 1e-3, "a new board starts at the reset scale, not the old zoom");
    await page.tap("#start-btn");
    await page.tap("#hint");
    await sleep(500);
    const inView = await page.evaluate(() => {
      const r = document.querySelector(".hint-ring").getBoundingClientRect();
      const f = document.querySelector("#field").getBoundingClientRect();
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      return cx >= f.left && cx <= f.right && cy >= f.top && cy <= f.bottom;
    });
    ok(inView, "the hint ring's centre is on screen");
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (problems.length) {
  console.log("\nPROBLEMS\n" + problems.join("\n"));
  process.exit(1);
}
console.log("\nall good");
