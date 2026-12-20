import { chromium } from "playwright";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("pageerror", console.error);
page.on("console", (m) => {
  if (m.type() === "error") console.error(m.text());
});
await page.goto("http://127.0.0.1:8193");
await page.waitForSelector(".card, .error", { timeout: 10000 });
for (const [width, height] of [
  [1440, 900],
  [1280, 720],
  [390, 844],
  [320, 720],
  [1024, 768],
]) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(120);
  console.log(
    width,
    await page.evaluate(() =>
      [...document.querySelectorAll("body,.messages,.timeline")].map((el) => [
        el.scrollWidth - el.clientWidth,
        el.scrollHeight - el.clientHeight,
      ]),
    ),
  );
  await page.screenshot({ path: "evidence/" + width + ".png" });
}
await browser.close();
