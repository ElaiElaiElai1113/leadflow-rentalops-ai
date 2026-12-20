// Exercise both local apps. Create one fictional tenancy, never change an existing lead.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const base = "http://127.0.0.1:8193",
  admin = "http://127.0.0.1:8260",
  dir = "evidence/won/";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 910 },
});
const errors = [];
ctx.on("page", (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(20000);
});
const page = await ctx.newPage();
const get = async (url) => {
  const res = await ctx.request.get(url);
  assert(res.ok(), String(res.status()));
  return res.json();
};
const flow = () => get(base + "/api/flow");
const board = () => get(admin + "/api/dashboard?agency=Leasing%20desk");
const wait = async (fn) => {
  for (let i = 0; i < 110; i++) {
    const result = await fn();
    if (result) return result;
    await page.waitForTimeout(350);
  }
  throw Error("Timed out waiting for " + fn);
};
const snap = async (p, name) => {
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: dir + name + ".png" });
};
const button = (p, name) => p.getByRole("button", { name, exact: true });
try {
  const initial = await board();
  assert(!Object.values(initial.cloud).some(Boolean));
  const leads = (await flow()).leads;
  let pair;
  for (const code of ["EG", "TS"])
    for (const home of [1, 2, 4, 5, 7, 8, 11]) {
      const ref = "LEAD-" + String(home).padStart(3, "0") + "-" + code;
      if (
        !pair &&
        !leads.some((l) => l.reference === ref) &&
        !initial.projects.some((p) => p.reference === ref)
      )
        pair = { contact: code, selected: home };
    }
  assert(pair, "No unused sample pair");
  const chat = async (action, proposal) => {
    const res = await ctx.request.post(base + "/api/chat", {
      data: { ...pair, action, proposal, text: "Viewing" },
    });
    assert(res.ok());
    return res.json();
  };
  const { receipt } = await chat("confirm", (await chat("lead")).proposal);
  assert(!receipt.existing);
  const ref = receipt.reference;
  const lead = await wait(async () =>
    (await flow()).leads.find((l) => l.reference === ref && l.agent && l.draft),
  );
  const url = base + "/leadflow#" + ref;
  console.log("New fixture", ref);
  await page.goto(url);
  const stage = page.getByLabel("Stage for " + lead.tenant);
  await stage.selectOption("Application");
  await wait(async () =>
    (await flow()).leads.find(
      (l) => l.reference === ref && l.stage === "Application",
    ),
  );
  await page.once("dialog", (d) => d.dismiss());
  await stage.selectOption("Won");
  assert.equal(await stage.inputValue(), "Application");
  page.once("dialog", (d) => d.accept());
  await stage.focus();
  await stage.press("ArrowDown");
  await page
    .getByText("Invite captured in Mailpit", { exact: false })
    .waitFor();
  assert(await stage.isDisabled());
  await snap(page, "won");
  const linked = (await board()).projects.filter((p) => p.reference === ref);
  assert.equal(linked.length, 1);
  const [client] = linked;
  assert.equal(client.owner, lead.agent);
  assert.equal(client.contact, lead.tenant);
  const invited = (await board()).jobs.filter(
    (j) => j.project === client.id && j.kind === "invite",
  );
  assert.equal(invited.length, 1);
  const mail = await get(
    "http://127.0.0.1:8127/api/v1/message/" + invited[0].receipt.message,
  );
  assert.equal(mail.To[0].Address, lead.email);
  assert(mail.Text.includes("http://127.0.0.1:8261/#" + client.token));
  assert(!JSON.stringify(await flow()).includes(client.token));
  const status = base + "/api/flow/onboarding/" + ref;
  await page.route(status, (r) => r.fulfill({ json: { offline: true } }));
  await page.getByText("Progress unavailable").waitFor();
  await snap(page, "offline");
  await page.unroute(status);
  await page.getByText("Waiting for tenant").waitFor();
  const open = async (p, name) => {
    const ready = ctx.waitForEvent("page");
    await p.getByRole("link", { name, exact: true }).click();
    return ready;
  };
  const operator = await open(page, "Open OnboardNow");
  const portal = await open(operator, "Tenant portal");
  assert.equal(
    await operator
      .getByRole("link", { name: "LeadFlow · " + ref })
      .getAttribute("href"),
    url,
  );
  await snap(operator, "project");
  await portal.setViewportSize({ width: 390, height: 844 });
  await button(portal, "Fill sample").click();
  await snap(portal, "tenant");
  await button(portal, "Submit plans").click();
  await portal.getByText("01 Plans received").waitFor();
  await portal
    .getByLabel("Upload file")
    .setInputFiles({
      name: "Move-in notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Sample walkthrough notes"),
    });
  await portal.getByText("Move-in notes.txt").waitFor();
  for (const item of ["Lease terms", "Key collection"])
    await button(portal, "Confirm " + item).click();
  const review = button(operator, "Approve & set up");
  await review.waitFor();
  await page.getByText("Plan ready for approval").waitFor();
  await snap(operator, "review");
  await review.click();
  await operator.getByText("Move-in checklist", { exact: true }).waitFor();
  for (const item of ["Lease terms", "Key collection"])
    await button(operator, "Verify " + item).click();
  for (const task of await operator.locator("button.task").all())
    await task.click();
  await button(operator, "Complete handoff").click();
  await page.getByText("Ready for move-in").waitFor();
  assert.equal((await get(status)).completed, 3);
  for (const [p, n] of [
    [operator, "operator"],
    [page, "lead"],
    [portal, "portal"],
  ]) {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.evaluate(() => window.scrollTo(0, 0));
    await snap(p, n + "-mobile");
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      n + " overflows",
    );
  }
  await page.goto(base + "/leadflow#Pipeline");
  await page.setViewportSize({ width: 1536, height: 960 });
  await page.locator(".lfBoard").waitFor();
  await snap(page, "board");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS",
    ref,
    client.id,
    "Won → invite → intake → approval → tasks → Ready",
  );
} catch (err) {
  for (const [i, p] of ctx.pages().entries()) await snap(p, "debug-" + i);
  throw err;
} finally {
  await browser.close();
}
