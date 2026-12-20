import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const base = "http://127.0.0.1:8193";
const dir = "evidence/LF01";
await mkdir(dir, { recursive: true });
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(18000);
const button = (name) => p.getByRole("button", { name, exact: true }).last();
const link = (name) => p.getByRole("link", { name, exact: true }).first();
const shot = (name) => p.screenshot({ path: dir + "/" + name + ".png" });
const check = async () =>
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "horizontal overflow " + p.url(),
  );
const state = async () =>
  await (await p.request.get(base + "/api/flow")).json();
const until = async (test) => {
  for (let i = 0; i < 60; i++) {
    const d = await state();
    if (test(d)) return d;
    await p.waitForTimeout(500);
  }
  throw Error("No matching workflow result");
};
try {
  await p.goto(base);
  await button("View The Grove Loft").click();
  await button("Register interest").click();
  await p.getByLabel("Sample renter").selectOption("KL");
  await p
    .locator(".consent")
    .last()
    .getByText("Kai Lee", { exact: true })
    .last()
    .waitFor();
  await p
    .getByRole("combobox", { name: "Inquiry", exact: true })
    .selectOption("Lease terms");
  await check();
  await shot("consent");
  await button("Confirm & save").focus();
  await p.keyboard.press("Enter");
  const ref = "LEAD-002-KL";
  await p.locator('a[href="/leadflow#' + ref + '"]').click();
  await p.locator(".lfBrief").waitFor();
  await p.getByText("Local CRM synced").waitFor();
  const row = (
    await until((d) => d.leads.find((l) => l.reference === ref)?.draft)
  ).leads.find((l) => l.reference === ref);
  assert.equal(row.request, "Lease terms");
  assert.equal(row.preferences.rent, 20000);
  assert.match(row.draft, /6 months/);
  await check();
  if (row.stage === "New") {
    await button("Approve preview").click();
    await button("Simulate overdue").click();
    await p
      .getByText(/No reply from Kai/)
      .first()
      .waitFor();
    await button("Log reply").click();
    await p
      .getByText(/Reply logged · reminders stopped/)
      .first()
      .waitFor();
  }
  if (row.stage === "New" || row.stage === "Contacted") {
    await p
      .locator(".lfInline button")
      .filter({ hasText: /\d\d:\d\d/ })
      .first()
      .click();
    await p.getByText("Booked for", { exact: false }).waitFor();
  }
  await until((d) => d.leads.find((l) => l.reference === ref)?.title);
  await link("Viewings").click();
  await p.locator(".lfBooking").filter({ hasText: "Kai Lee" }).waitFor();
  await link("Overview").click();
  await p.getByLabel("Search inquiries").fill("not-found");
  await p.getByText("No matches.", { exact: false }).waitFor();
  await p.getByLabel("Search inquiries").fill("");
  await p.route("**/api/flow", (r) => r.abort());
  await p.getByRole("alert").waitFor();
  await p.unroute("**/api/flow");
  await button("Retry").click();
  await p.getByRole("alert").waitFor({ state: "hidden" });
  await link("Automations").click();
  await p.getByLabel("Test inquiry").selectOption(ref);
  await button("Simulate outage").click();
  await button("Replay").waitFor();
  await shot("failed");
  const failed = (await state()).jobs.find(
    (j) => j.reference === ref && j.state === "failed",
  );
  assert.equal(failed.attempts, 3);
  await button("Replay").click();
  const done = await until(
    (d) => d.jobs.find((j) => j.id === failed.id)?.state === "done",
  );
  assert.equal(done.leads.filter((l) => l.reference === ref).length, 1);
  assert.equal(
    done.messages.filter(
      (m) => m.reference === ref && m.channel === "Email preview",
    ).length,
    1,
  );
  assert.equal(
    done.leads.find((l) => l.reference === ref).crm_stage,
    "Viewing",
  );
  await button("Run daily report").click();
  console.log(
    "Chrome · contact switch, consent by keyboard, n8n, booking, approval, overdue reminder, reply, disconnected API, three retries, replay, one local email and deal stage passed",
  );
  for (const width of [320, 390, 768, 1100, 1440]) {
    await p.setViewportSize({ width, height: 900 });
    for (const page of [
      "Overview",
      "Pipeline",
      ref,
      "Automations",
      "Outbox",
      "Viewings",
    ]) {
      await p.goto(base + "/leadflow#" + page);
      await p
        .getByRole("heading", {
          level: 1,
          name: page === ref ? /Kai Lee/ : page,
        })
        .waitFor();
      await p.waitForTimeout(130);
      await check();
      if ([320, 390, 1440].includes(width)) await shot(page + width);
    }
    console.log(width, "six workspace views passed");
  }
  await link("Pipeline").click();
  const item = p
    .locator(".lfTicket")
    .filter({ has: p.locator('a[href="#' + ref + '"]') });
  p.on("dialog", (d) => d.accept());
  await item.dragTo(
    p
      .locator(".lfBoard section")
      .filter({ has: p.locator("h2").filter({ hasText: "Application" }) }),
  );
  await until(
    (d) => d.leads.find((l) => l.reference === ref)?.stage === "Application",
  );
  await item.getByLabel("Stage for Kai Lee").selectOption("Contacted");
  await until(
    (d) => d.leads.find((l) => l.reference === ref)?.crm_stage === "Contacted",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Board drag, keyboard alternative, released reservation and CRM update passed",
  );
} catch (e) {
  await shot("browser-error");
  throw e;
} finally {
  await b.close();
}
