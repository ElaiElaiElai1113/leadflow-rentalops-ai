import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(12000);
const button = (name) => page.getByRole("button", { name, exact: true });
const click = async (name) => button(name).last().click();
const recent = () => page.locator(".turn").last();
const ready = async () =>
  page.locator(".done").first().waitFor({ state: "attached" });
const text = async (s) =>
  recent().getByText(s, { exact: false }).last().waitFor();
const input = page.getByRole("textbox", { name: "Message" });
const send = async (s) => {
  await input.fill(s);
  await input.press("Enter");
  await ready();
};
const checkWidth = async () =>
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
try {
  await page.goto("http://127.0.0.1:8193");
  await ready();
  assert.equal(await page.locator(".card").count(), 3);
  await page.locator("details.output summary").click();
  assert.match(
    await page.locator("details.output pre").innerText(),
    /Acacia Residences/,
  );
  await click("Save Acacia Residences");
  await click("Properties");
  await click("Saved (1)");
  assert.equal(await page.locator(".card").count(), 1);
  await click("Assistant");
  await click("Compare pet policies");
  await text("15 kg");
  await click("Tour the cheapest one");
  await text("Palma Studio");
  assert.equal(await recent().locator(".slot").count(), 3);
  await button("View Acacia Residences").focus();
  await page.keyboard.press("Enter");
  await text("12-month");
  await send("What is the minimum lease?");
  await text("12 months");
  await click("Register interest");
  await click("Cancel");
  await text("Cancelled.");
  const before = await (
    await page.request.get("http://127.0.0.1:8193/api/leads")
  ).json();
  for (let i = 0; i < 2; i++) {
    await send("Register interest in Acacia Residences");
    await click("Confirm & save");
    await text("LEAD-001-MR");
  }
  await click("View leads");
  await page.locator(".row").first().waitFor();
  assert.equal(
    await page.locator(".row").count(),
    before.length + Number(!before.some((l) => l.home_id === 1)),
  );
  assert.equal(
    await page.locator(".row").filter({ hasText: "LEAD-001-MR" }).count(),
    1,
  );
  await page.screenshot({ path: "evidence/leads.png" });
  await click("Assistant");
  await click("Viewing times");
  await recent().locator(".slot").first().waitFor();
  await page.screenshot({ path: "evidence/viewings.png" });
  await click("Properties");
  await click("Saved (1)");
  await click("View Narra Suites");
  await text("Narra Suites is currently unavailable");
  for (const prompt of ["Check viewing times", "Register interest"]) {
    await send(prompt);
    await text("Narra Suites is currently unavailable");
    assert.equal(await recent().locator(".slot,.consent").count(), 0);
  }
  await click("New chat");
  assert.ok(await input.evaluate((el) => el === document.activeElement));
  await send("Show me apartments under 10k");
  await text("No homes match");
  await page.route("**/api/chat", (r) => r.abort(), { times: 1 });
  await input.fill("Studios in Matina");
  await input.press("Enter");
  await page.getByRole("alert").waitFor();
  await click("Retry");
  await recent().getByRole("button", { name: "View Palma Studio" }).waitFor();
  await click("Demo guide");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("dialog").isVisible(), false);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await page.reload();
    await ready();
    await checkWidth();
    await click("Agent activity");
    await page.locator("details.output summary").click();
    await checkWidth();
    await click("Chat");
    await click("View The Grove Loft");
    await text("corner loft");
    await click("Viewing times");
    await recent().locator(".slot").first().waitFor();
    await checkWidth();
    await click("Properties");
    await page.locator(".card").first().waitFor();
    await checkWidth();
    await click("Leads");
    await page.locator(".row").first().waitFor();
    await checkWidth();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Chrome passed: chat, trace, saved filter, keyboard, policies, tours, cancellation, lead retry, empty, network recovery, mobile 320/390/768",
  );
} catch (e) {
  await page.screenshot({ path: "evidence/failure.png" });
  console.log((await page.locator("body").innerText()).slice(-1100));
  throw e;
} finally {
  await browser.close();
}
