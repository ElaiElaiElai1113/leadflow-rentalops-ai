// Records the running application. Only the chapter strip, title and closing screen are added.
import { chromium } from "playwright";
import { mkdir, rename, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:8193",
  dir = "evidence/LF01",
  size = { width: 1600, height: 900 };
await mkdir(dir, { recursive: true });
const b = await chromium.launch({ channel: "chrome" });
const context = await b.newContext({
  viewport: size,
  recordVideo: { dir, size },
});
const p = await context.newPage(),
  video = p.video();
const pause = (ms) => p.waitForTimeout(ms);
p.setDefaultTimeout(18000);
const start = Date.now(),
  cues = [];
const cue = async (part, text, ms = 0) => {
  const time = Date.now() - start;
  cues.push({ part, text, time });
  console.log(time, part, text);
  await p.evaluate(
    ({ part, text }) => {
      document.querySelector("#tag").textContent = part;
      document.querySelector("#label").textContent = text;
    },
    { part, text },
  );
  await pause(ms);
};
const f = p.frameLocator("iframe");
const action = (name) => f.getByRole("button", { name, exact: true }).last();
const nav = (name) =>
  f.getByRole("link", { name, exact: true }).first().click();
const center = async (loc) => {
  await loc.evaluate((el) =>
    el.scrollIntoView({ behavior: "smooth", block: "center" }),
  );
  await pause(840);
};
const contacts = await (
  await context.request.get(origin + "/api/profiles")
).json();
const existing = await (
  await context.request.get(origin + "/api/leads")
).json();
const code = Object.keys(contacts).find(
  (c) => !existing.some((l) => l.reference === "LEAD-003-" + c),
);
assert(code);
const ref = "LEAD-003-" + code,
  tenant = contacts[code].tenant;
try {
  await p.route(origin + "/screen", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<meta charset="utf-8"><style>
*{box-sizing:border-box} body{margin:0;background:#15132e;color:white;font-family:Arial,sans-serif;overflow:hidden}
iframe{display:block;border:0;width:1440px;height:720px;transform:scale(1.111111);transform-origin:top left;background:white}
footer{position:fixed;bottom:0;width:100%;height:100px;display:flex;align-items:center;gap:30px;padding:0 50px}
#tag,.k{font-size:17px;font-weight:bold;letter-spacing:.12em;text-transform:uppercase;color:#c1b3ff}
#tag{border-right:1px solid #565175;padding:10px 30px 10px 0}
#label{font-size:26px;letter-spacing:-.02em}
article{position:fixed;inset:0;background:radial-gradient(ellipse at 86% 40%,#41378a 0%,transparent 60%),#15132e;display:flex;align-items:center;padding:8%;transition:opacity .5s}
h1{font-size:95px;letter-spacing:-.065em;margin:28px 0 14px}h1 em{font-style:normal;color:#b29dff}p{font-size:36px;color:#e8e5ff;letter-spacing:-.025em;max-width:890px;line-height:1.32}aside{font-size:20px;color:#bfbad8;margin-top:84px}
.node{position:absolute;right:9%;width:370px;display:grid;gap:48px}
.node b{font-size:26px;letter-spacing:-.02em;padding:26px;background:#ffffff11;border:1px solid #ffffff44;border-radius:20px;position:relative}
.node b:not(:last-child):after{content:"";position:absolute;left:45px;top:100%;height:50px;width:2px;background:#b9a6ff}
.node span{color:#cebdff;margin-right:26px}
</style><iframe title="Local application" src="/"></iframe><footer><div id="tag"></div><div id="label"></div></footer>
<article><div><div class="k">RentalOps AI &nbsp; / &nbsp; Local walkthrough</div><h1>LeadFlow <em>AI</em></h1><p>From rental inquiry to booked viewing</p><aside>Elijah De Los Santos &nbsp; · &nbsp; Full-stack development & automation</aside></div>
<div class="node"><b><span>01</span> RentalOps</b><b><span>02</span> n8n workflows</b><b><span>03</span> Leasing desk</b></div></article>`,
    }),
  );
  await p.goto(origin + "/screen");
  await action("View Palma Studio").waitFor();
  await pause(3300);
  await cue(
    "01   Search",
    "A renter needs parking and a pet-friendly home under ₱20,000 a month.",
  );
  await p.locator("article").evaluate((e) => {
    e.style.opacity = "0";
    e.style.pointerEvents = "none";
  });
  await pause(4500);
  await action("View Palma Studio").click();
  await pause(2300);
  await cue(
    "02   Consent",
    "The renter chooses Palma Studio and reviews the inquiry before saving.",
  );
  await action("Register interest").click();
  if (code !== "MR") await f.getByLabel("Sample renter").selectOption(code);
  await f.locator(".consent strong").getByText(tenant).last().waitFor();
  await pause(3400);
  await action("Confirm & save").click();
  const open = f.locator('a[href="/leadflow#' + ref + '"]').last();
  await open.waitFor();
  await cue(
    "03   Intake",
    "One database transaction saves the inquiry and queues the automation.",
    2300,
  );
  await open.click();
  await f.getByText("Local CRM synced").waitFor();
  await action("Approve preview").waitFor();
  await cue(
    "04   Handoff",
    "Qwen summarizes the request. n8n routes it to an agent and prepares a draft.",
    4900,
  );
  await center(action("Approve preview"));
  await cue(
    "05   Approval",
    "The agent checks the reply and approves a local preview. No email leaves the demo.",
    2400,
  );
  await action("Approve preview").click();
  await action("Log reply").waitFor();
  await pause(2200);
  const slot = f
    .locator(".lfInline button")
    .filter({ hasText: /\d\d:\d\d/ })
    .first();
  await center(slot);
  await cue(
    "06   Calendar",
    "A reservation holds the home and the agent for the same time slot.",
    2200,
  );
  await slot.click();
  await f.getByText("Booked for", { exact: false }).waitFor();
  await pause(1800);
  await nav("Viewings");
  await f.locator(".lfBooking").filter({ hasText: tenant }).waitFor();
  await pause(3400);
  await nav("Pipeline");
  await cue(
    "07   Pipeline",
    "The inquiry moves to Viewing. Each card links back to its history.",
    4600,
  );
  await nav("Automations");
  await cue(
    "08   Reliability",
    "What happens if a CRM sync fails? This test interrupts three consecutive attempts.",
  );
  await f.getByLabel("Test inquiry").selectOption(ref);
  await pause(2000);
  await action("Simulate outage").click();
  await pause(3000);
  await cue(
    "08   Reliability",
    "Retries wait progressively longer. An unresolved failure goes to an operator.",
  );
  await action("Replay").waitFor();
  const fail = f
    .locator(".lfRun")
    .filter({ hasText: "Replay" })
    .filter({ hasText: tenant })
    .first();
  const id = (await fail.locator("small").innerText()).match(/#\d+/)[0];
  await fail.locator("summary").click();
  await pause(2400);
  await cue(
    "09   Recovery",
    "Replay reuses the same event and updates the existing deal.",
    1200,
  );
  await action("Replay").click();
  const restored = f
    .locator(".lfRun")
    .filter({ hasText: new RegExp("CRM sync\\s*" + id + " ·") })
    .first();
  await restored.locator(".lfdone").waitFor();
  if (!(await restored.locator("details").evaluate((d) => d.open)))
    await restored.locator("summary").click();
  await center(restored.locator("pre"));
  await cue(
    "09   Recovery",
    "The completed run shows its n8n execution number and the matching lead reference.",
    4700,
  );
  await nav("Overview");
  await f.getByLabel("Search inquiries").fill(ref);
  await cue(
    "10   Verified",
    "One inquiry, one viewing and a record of each attempt. All data is fictional.",
    4000,
  );
  await p.locator("article").evaluate((e) => {
    e.querySelector(".k").textContent = "RentalOps AI  /  LeadFlow AI";
    e.querySelector("h1").innerHTML = "Eight <em>workflows</em>";
    e.querySelector("p").textContent =
      "React · FastAPI · PostgreSQL · n8n · Qwen";
    e.querySelector("aside").textContent =
      "Elijah De Los Santos     /     Local demo with synthetic data";
    e.style.opacity = "1";
  });
  await pause(3500);
  await writeFile(dir + "/captions.json", JSON.stringify(cues, null, 2));
  console.log("complete", ref, Date.now() - start);
} catch (e) {
  await p.screenshot({ path: dir + "/record-error.png" });
  throw e;
} finally {
  await context.close();
  await rename(await video.path(), dir + "/leadflow.webm");
  await b.close();
}
