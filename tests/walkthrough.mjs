// Capture the local application. The only overlay is a caption strip below the app.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const size = { width: 1440, height: 960 };
const browser = await chromium.launch({ channel: "chrome" });
const dir = "evidence/recording";
await mkdir(dir, { recursive: true });
const context = await browser.newContext({
  viewport: size,
  recordVideo: { dir, size },
});
const p = await context.newPage();
p.setDefaultTimeout(12000);
const caption = async (part, text, seconds = 8) => {
  console.log(part, text);
  await p.evaluate(
    ([part, text]) => {
      document.querySelector("#part").textContent = part;
      document.querySelector("#line").textContent = text;
    },
    [part, text],
  );
  await p.waitForTimeout(seconds * 1000);
};
const click = async (name) =>
  p.getByRole("button", { name, exact: true }).last().click();
const latest = () => p.locator(".turn").last();
const wait = async (s) =>
  latest().getByText(s, { exact: false }).last().waitFor();
const write = async (message) => {
  const box = p.getByRole("textbox", { name: "Message" });
  await box.pressSequentially(message, { delay: 52 });
  await p.waitForTimeout(700);
  await box.press("Enter");
};
try {
  await p.goto("http://127.0.0.1:8193");
  await p.addStyleTag({
    content:
      "main{height:calc(100dvh - var(--nav) - 86px)} #caption{position:fixed;inset:auto 0 0;height:86px;display:flex;gap:28px;align-items:center;background:#211b3a;color:#fff;font:500 22px 'Inter Variable';padding:0 46px}#part{color:#c6b9ff;font-size:15px;letter-spacing:1px;font-weight:700;border-right:1px solid #645a83;padding-right:28px}",
  });
  await p.evaluate(() => {
    const caption = document.createElement("section");
    caption.id = "caption";
    caption.innerHTML = '<span id="part"></span><span id="line"></span>';
    document.body.append(caption);
  });
  await wait("I found 3");
  await caption(
    "01   /   INQUIRY",
    "A tenant needs a pet-friendly home with parking in Davao City for ₱20,000 a month.",
  );
  await caption(
    "01   /   INQUIRY",
    "A local language model selects a search tool. Python turns the request into exact filters.",
  );
  await p.locator(".output summary").first().click();
  await caption(
    "02   /   SEARCH",
    "Expand Output to compare the three database matches with the cards in chat.",
  );
  await p.locator(".output summary").first().click();
  await caption(
    "02   /   SEARCH",
    "The right panel shows the model’s decision time and the tool’s measured runtime.",
    7,
  );
  await write("Compare pet policies");
  await wait("15 kg");
  await caption(
    "03   /   POLICY",
    "A follow-up uses the previous matches to look up each home’s pet policy.",
  );
  await caption(
    "03   /   POLICY",
    "Palma Studio allows a dog up to 15 kg. It also has the lowest rent of these three.",
    7,
  );
  await write("Tell me about Palma Studio");
  await wait("private terrace");
  await caption(
    "04   /   DETAILS",
    "The property record confirms the monthly rent, minimum lease and included parking.",
  );
  await click("Register interest");
  await wait("Mia Reyes");
  await caption(
    "05   /   CONSENT",
    "The tenant reviews a fictional profile first. Nothing has been written yet.",
  );
  await click("Confirm & save");
  await wait("LEAD-003-MR");
  await p.locator(".output summary").first().click();
  await caption(
    "06   /   LEAD",
    "The Apps Script runs against a local sheet adapter. PostgreSQL stores the confirmed row.",
  );
  await click("View leads");
  await p.locator(".row").filter({ hasText: "LEAD-003-MR" }).waitFor();
  await caption(
    "06   /   LEAD",
    "The same reference appears in Leads. No Google account or external message is involved.",
  );
  await click("Assistant");
  await write("Register interest in Palma Studio");
  await wait("Mia Reyes");
  await click("Confirm & save");
  await wait("Already saved");
  await caption(
    "07   /   RETRY",
    "Submitting the same inquiry again returns the original reference and prevents duplicate rows.",
  );
  await write("Check viewing times");
  await latest().locator(".slot").first().waitFor();
  await caption(
    "08   /   VIEWINGS",
    "The scheduling tool checks the property’s weekly availability in Philippine time.",
  );
  await caption(
    "08   /   VIEWINGS",
    "The tenant gets three suggested visits. No appointment is booked.",
    7,
  );
  await click("New chat");
  await write("Show me apartments under 10k");
  await wait("No homes match");
  await caption(
    "09   /   LIMITS",
    "When the budget is too low, the assistant reports zero results and suggests how to adjust.",
  );
  await click("New chat");
  await click("Run sample search");
  await wait("I found 3");
  await caption(
    "10   /   REPLAY",
    "Try a new search or inspect any tool’s inputs and results. All data in this demo is fictional.",
  );
  await context.close();
  await p.video().saveAs("evidence/RentalOps-walkthrough.webm");
} finally {
  await browser.close();
}
