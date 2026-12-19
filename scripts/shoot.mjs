// Headless evidence: initial / high oblique (roofs+boundary) / settings /
// fog none vs thick / night / 320px. Serves repo root.
import puppeteer from "../web/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".bin": "application/octet-stream" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  const file = path.join(root, p);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end(); return;
  }
  res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN ||
    `${process.env.HOME}/.cache/puppeteer/chrome-headless-shell/linux-160.0.8195.19/chrome-headless-shell-linux64/chrome-headless-shell`,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name) => page.screenshot({ path: path.join(root, "evidence", name) });
async function tapLabel(label) {
  const btns = await page.$$("button");
  for (const b of btns) {
    if ((await b.evaluate((el) => el.getAttribute("aria-label"))) === label) {
      await b.tap(); return true;
    }
  }
  return false;
}
async function tapText(text) {
  return page.evaluate((t) => {
    const els = [...document.querySelectorAll("button, [role=radio], [role=tab], label, span, div")];
    const el = els.filter((e) => e.textContent.trim() === t)
      .sort((a, b) => a.children.length - b.children.length)[0];
    if (!el) return false;
    (el.closest("button") || el).click();
    return true;
  }, text);
}

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded", timeout: 180000 });
await sleep(4500);
await shot("site_390.png");
console.log("scene stats:", await page.evaluate(() => {
  const c = document.querySelector("canvas");
  return { buildings: c?.dataset.buildings, triangles: c?.dataset.triangles,
           roofTris: c?.dataset.roofTris, roofFallbacks: c?.dataset.roofFallbacks };
}));

// drag down: higher oblique — roofs solid, data boundary must not show
await page.touchscreen.touchStart(200, 300);
for (let i = 1; i <= 14; i++) {
  await page.touchscreen.touchMove(200, 300 + i * 16);
  await sleep(40);
}
await page.touchscreen.touchEnd();
await sleep(1600);
await shot("site_390_roof.png");
await tapLabel("視点を戻す");
await sleep(900);

// settings sheet
await tapLabel("設定を開く");
await sleep(1400);
await shot("site_390_settings.png");

// fog: none
await tapText("なし");
await sleep(600);
await page.keyboard.press("Escape");
await sleep(3400);
await shot("site_390_fog_none.png");

// fog: thick
await tapLabel("設定を開く");
await sleep(1100);
await tapText("濃い");
await sleep(600);
await page.keyboard.press("Escape");
await sleep(3400);
await shot("site_390_fog_thick.png");

// back to standard, then night
await tapLabel("設定を開く");
await sleep(1100);
await tapText("標準");
await sleep(600);
await page.keyboard.press("Escape");
await sleep(1200);
await tapLabel("夜にする");
await sleep(2800);
await shot("site_390_night.png");

await page.setViewport({ width: 320, height: 700, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await page.reload({ waitUntil: "domcontentloaded", timeout: 180000 });
await sleep(4000);
await shot("site_320.png");

console.log("console errors:", errors.length ? errors : "none");
await browser.close();
server.close();
