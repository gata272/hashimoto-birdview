// Headless evidence: initial / after drag / night / 320px. Serves repo root.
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
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded", timeout: 180000 });
await new Promise((r) => setTimeout(r, 3500));
await page.screenshot({ path: path.join(root, "evidence/site_390.png") });
console.log("roof stats:", await page.evaluate(() => {
  const c = document.querySelector("canvas");
  return { roofTris: c?.dataset.roofTris, roofFallbacks: c?.dataset.roofFallbacks };
}));

// drag down: raise camera to a higher oblique, roofs must read as solid caps
await page.touchscreen.touchStart(200, 300);
for (let i = 1; i <= 14; i++) {
  await page.touchscreen.touchMove(200, 300 + i * 16);
  await new Promise((r) => setTimeout(r, 40));
}
await page.touchscreen.touchEnd();
await new Promise((r) => setTimeout(r, 1600));
await page.screenshot({ path: path.join(root, "evidence/site_390_roof.png") });

// back to home view for the drag evidence
const homeBtns = await page.$$("button");
for (const b of homeBtns) {
  const label = await b.evaluate((el) => el.getAttribute("aria-label"));
  if (label === "視点を戻す") { await b.tap(); break; }
}
await new Promise((r) => setTimeout(r, 900));

// drag left/up: orbit the viewpoint
await page.touchscreen.touchStart(300, 420);
for (let i = 1; i <= 12; i++) {
  await page.touchscreen.touchMove(300 - i * 16, 420 - i * 7);
  await new Promise((r) => setTimeout(r, 40));
}
await page.touchscreen.touchEnd();
await new Promise((r) => setTimeout(r, 1600));
await page.screenshot({ path: path.join(root, "evidence/site_390_drag.png") });

// night toggle
const btns = await page.$$("button");
for (const b of btns) {
  const label = await b.evaluate((el) => el.getAttribute("aria-label"));
  if (label === "夜にする") { await b.tap(); break; }
}
await new Promise((r) => setTimeout(r, 2600));
await page.screenshot({ path: path.join(root, "evidence/site_390_night.png") });

await page.setViewport({ width: 320, height: 700, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.reload({ waitUntil: "domcontentloaded", timeout: 180000 });
await new Promise((r) => setTimeout(r, 3000));
await page.screenshot({ path: path.join(root, "evidence/site_320.png") });

console.log("console errors:", errors.length ? errors : "none");
await browser.close();
server.close();
