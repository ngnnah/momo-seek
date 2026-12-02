// Plays the game on an emulated phone (390 × 844, touch) in the Mac's Chrome:
// screenshots of the home page and every level, then a scripted round per level
// (start, a miss, a pinch-free zoom, a hint, a tap on Sushiro, the Found card).
// Usage: node check.mjs [base url]   (default: serves this folder on port 8765)
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { mkdirSync } from "node:fs";

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let base = process.argv[2];
let server;
if (!base) {
  // A small static server for this folder (Python's dropped connections under 400 icons at once).
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^\/+/, "") || "index.html";
    try {
      const body = await readFile(join(process.cwd(), path.endsWith("/") ? path + "index.html" : path));
      res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(8765);
  base = "http://localhost:8765/?offline"; // the phone check never touches the database;
}
mkdirSync("out", { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: process.env.CI ? ["--no-sandbox"] : [] });
const problems = [];
try {
  const page = await browser.newPage();
  await page.emulate({
    viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });
  page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`failed: ${r.url()}`));
  page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`));

  await page.goto(base, { waitUntil: "networkidle0" });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  if (sw > 390) problems.push(`home is ${sw} px wide, wider than the phone`);
  await page.screenshot({ path: "out/home.png", fullPage: true });

  for (const [board, scene, level] of [["sushiro", "street", "little"], ["camping", "field", "kid"], ["konbini", "arcade", "grown"], ["doctor-yellow", "transit", "expert"], ["reef", "reef", "kid"], ["camping", "reef", "expert"], ["sushiro", "shelf", "grown"], ["momo-sock", "castle-park", "kid"], ["dad-glasses", "play-corner", "expert"], ["family-bike", "castle-park", "grown"], ["reef", "aquarium", "kid"], ["find-dad", "castle-park", "kid"], ["find-momo", "play-corner", "expert"], ["find-mom", "aquarium", "grown"], ["momo-boss", "street", "kid"], ["momo-boss", "castle-park", "expert"]]) {
    await page.goto(`${base}#${board}/${scene}/${level}/4821`, { waitUntil: "networkidle0" });
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector("#start:not([hidden])");
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 390) problems.push(`${level}: play screen is ${w} px wide`);
    const broken = await page.evaluate(() => [...document.querySelectorAll("#world img")].filter((i) => !i.naturalWidth).map((i) => i.src));
    if (broken.length) problems.push(`${level}: ${broken.length} images didn't load, e.g. ${broken[0]}`);
    await page.screenshot({ path: `out/${board}-${scene}-${level}-start.png` });
    await page.tap("#start-btn");
    await page.screenshot({ path: `out/${board}-${scene}-${level}.png` });

    // A tap on empty ground far from Sushiro: one miss after the double-tap wait.
    const far = await page.evaluate(() => {
      const t = document.querySelector(".pin[data-target]").getBoundingClientRect();
      const f = document.querySelector("#field").getBoundingClientRect();
      // The far corner from Sushiro, kept clear of the zoom buttons at the bottom right.
      return { x: t.x > f.x + f.width / 2 ? f.x + 15 : f.right - 80, y: t.y > f.y + f.height / 2 ? f.y + 15 : f.bottom - 15 };
    });
    await page.touchscreen.tap(far.x, far.y);
    await new Promise((r) => setTimeout(r, 500));
    await page.tap("#hint");
    await new Promise((r) => setTimeout(r, 450));
    await page.screenshot({ path: `out/${board}-${scene}-${level}-hint.png` });
    // A screen point where the given icon is the one on top, inside the board's box; null if none.
    const visible = (sel) =>
      page.evaluate((sel) => {
        const f = document.querySelector("#field").getBoundingClientRect();
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          for (let i = 1; i < 6; i++)
            for (let j = 1; j < 6; j++) {
              const x = r.x + (r.width * i) / 6;
              const y = r.y + (r.height * j) / 6;
              if (x < f.x || x > f.right || y < f.y || y > f.bottom) continue;
              if (x > f.right - 60 && y > f.bottom - 120) continue; // under the zoom buttons
              if (document.elementsFromPoint(x, y).find((e) => e.classList?.contains("pin")) === el) return { x, y };
            }
        }
        return null;
      }, sel);

    let misses = 1;
    if (level === "expert" && (await page.$(".pin[data-variant]"))) { // sets whose mirror image is the same thing have no impostors
      // Tapping an impostor (a changed copy of Sushiro) is a miss, never a win.
      const imp = await visible(".pin[data-variant]");
      if (!imp) problems.push("expert: no impostor visible to tap");
      else {
        await page.touchscreen.tap(imp.x, imp.y);
        await new Promise((r) => setTimeout(r, 500));
        misses++;
        if (await page.$("#found:not([hidden])")) problems.push("expert: an impostor won the round");
      }
    }
    await page.tap("#zoom-in");
    await new Promise((r) => setTimeout(r, 400));
    // Tap a visible part of Sushiro (zooming back out first if it went off screen).
    let t = await visible(".pin[data-target]");
    for (let k = 0; !t && k < 5; k++) {
      await page.tap("#zoom-out");
      await new Promise((r) => setTimeout(r, 400));
      t = await visible(".pin[data-target]");
    }
    if (!t) problems.push(`${level}: Sushiro isn't visible anywhere on screen`);
    else await page.touchscreen.tap(t.x, t.y);
    await page.waitForSelector("#found:not([hidden])", { timeout: 3000 }).catch(() => problems.push(`${level}: tapping Sushiro didn't win`));
    const stats = await page.$eval("#found-stats", (e) => e.textContent);
    const want = `${misses} miss${misses === 1 ? "" : "es"} · 1 hint`;
    if (!stats.includes(want)) problems.push(`${level}: stats read "${stats}", expected "${want}"`);
    await page.screenshot({ path: `out/${board}-${scene}-${level}-found.png` });
    console.log(`${board} ${scene} ${level}: ${stats}`);
  }

  // A slow board must not draw over a newer one: open the long castle park board with its
  // pictures held back, go Home, open a street board, and only the street board may show.
  const slow = await browser.newPage();
  await slow.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await slow.setCacheEnabled(false);
  await slow.setRequestInterception(true);
  slow.on("request", (r) => (/castle-park-\d\.webp/.test(r.url()) ? setTimeout(() => r.continue(), 2500) : r.continue()));
  await slow.goto(base, { waitUntil: "networkidle0" });
  await slow.evaluate(() => (location.hash = "#find-dad/castle-park/kid/1111"));
  await new Promise((r) => setTimeout(r, 300));
  await slow.evaluate(() => (location.hash = ""));
  await new Promise((r) => setTimeout(r, 300));
  await slow.evaluate(() => (location.hash = "#sushiro/street/kid/4821"));
  await new Promise((r) => setTimeout(r, 4000));
  const drawn = await slow.evaluate(() => ({
    scenes: [...document.querySelectorAll("#world img.scene")].map((i) => i.src.split("/").pop()),
    targets: document.querySelectorAll("#world .pin[data-target]").length,
  }));
  if (drawn.scenes.join() !== "street.webp" || drawn.targets !== 1)
    problems.push(`a slow earlier board drew over the newer one: scenes ${drawn.scenes.join(", ")}, ${drawn.targets} targets`);
  else console.log("slow earlier board: only the newer board shows");
} finally {
  await browser.close();
  server?.close();
}
if (problems.length) {
  console.log("PROBLEMS\n" + problems.join("\n"));
  process.exit(1);
}
console.log("all good");
