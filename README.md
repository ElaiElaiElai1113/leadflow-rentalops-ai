# LeadFlow AI + RentalOps AI

A renter searches fictional Davao listings in RentalOps and confirms interest. The LeadFlow leasing desk tracks the request, assigns an agent, prepares a reply and reserves a viewing. This is a single-user demo for Windows x64. Use synthetic contacts only.

## Try it locally

Start Docker Desktop in Linux container mode. From this folder in PowerShell, run the following once dependencies are installed.

```powershell
docker compose up -d --wait --wait-timeout 240
.\.venv\Scripts\python.exe start.py
```

For a fresh checkout, run these setup commands first. They download the model and llama.cpp, install embedded PostgreSQL, and build the React UI. Allow several GB of free space. Tested with Python 3.14, Node 24, Windows curl and Chrome.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm ci
.\.venv\Scripts\python.exe model_setup.py
npm run build
```

In a second terminal, optionally run `.\.venv\Scripts\python.exe demo.py` once to add eight sample cases. Existing contact and property pairs are skipped. The demo uses a dedicated PostgreSQL data directory under `.local`. Refreshing the browser keeps the cases.

1. Open [RentalOps](http://127.0.0.1:8193). Try the sample search, compare pet policies and open a listing.
2. Select **Register interest**, choose a sample renter and an inquiry type, then **Confirm & save**. Choose a new combination for a fresh workflow. Repeating a pair returns its original receipt.
3. Open [LeadFlow](http://127.0.0.1:8193/leadflow). Follow the assignment and review the draft. **Approve preview** records a simulated contact in the local outbox. No message is sent. Simulate a missed reply and log a response to stop reminders.
4. Reserve a time in the inquiry. Check Viewings and Pipeline. Drag a card or use its stage selector. Changing away from Viewing asks before removing the reservation.
5. Under **Automations**, select an inquiry and simulate a CRM outage. Watch the new run fail three times. Replay it and expand the completed run to inspect the execution ID. Check the latest deal stage.

Use Ctrl+C to stop the foreground server, or `.\Stop-RentalOps.ps1` for this checkout's hidden preview. Run `docker compose down` to stop the dedicated workflow container. Rebuild after UI edits. Restart Python after backend changes.

## How it works

- React and TypeScript use the same FastAPI server. The chat uses llama.cpp on 127.0.0.1:8194 with Qwen2.5 1.5B Instruct to route free text. Property data, availability, price and lease terms come from PostgreSQL. Suggestions in chat do not reserve slots.
- The server validates the preview against a fictional contact and property. Node runs the Apps Script handler against local service substitutes. The lead, structured search filters, selected request type and intake event commit together. Private chat transcripts are not stored. Deduplication uses the property and contact.
- The worker leases events with PostgreSQL row locks. Calls to n8n and Qwen happen outside the transaction. A matching lease is required before recording workflow outputs and dependent jobs together. Failed jobs wait two and four seconds before the next attempt. A manual replay reuses the event ID.
- The local model summarizes the selected request type and can suggest a short acknowledgement. Only approved openings are used. n8n formats the remaining reply from listing data and a template. A fallback keeps the workflow usable if inference is unavailable.
- The CRM, calendar, email previews and team inbox are PostgreSQL-backed simulations. A separate contact table and one deal per inquiry keep repeat syncs safe. A reservation must have a unique home and agent for that slot. No real Google, Slack, HubSpot, hosted Supabase or email connection is configured.

## Importable n8n workflows

The pinned image runs locally on 127.0.0.1:5689. At startup it imports and activates the eight JSON files in [workflows](workflows) inside a temporary n8n database. The editor is disabled for this demo. Execution receipts and business state live in PostgreSQL on 127.0.0.1:56743. Keep everything on loopback. There is no production authentication.

| Workflow | Trigger and result |
|---|---|
| Intake | Confirmed inquiry → structured summary |
| Assignment | Intake complete → least-loaded agent and team notification |
| CRM | Assignment or stage change → contact and deal mapping |
| Draft | Assigned inquiry → reply for operator review |
| Calendar | Reserved slot → local invitation |
| Reminder | Unanswered approved preview after 24 hours → review task |
| Report | First worker check of the day in Manila, or manual request → activity snapshot |
| Recovery | Exhausted retries → incident notification |

The worker owns scheduling and effects. Each n8n webhook receives an event ID and data, computes its result and returns an execution receipt. Regenerate the exports after editing `workflow_exports.py`, then run `docker compose up -d --force-recreate --wait --wait-timeout 240`. If Docker was offline, restore the container and replay failed jobs.

## Verification and recording

Start all local services first. Python tests use a disposable database. Browser checks exercise Chrome and add fictional records. The recorder uses another available Palma contact. Ensure no unresolved failures before recording. Use the Playwright FFmpeg runtime for video capture.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
New-Item -ItemType Directory -Force evidence
npm run test:ui
node tests/leadflow.mjs
node tests/record-leadflow.mjs
```

The walkthrough is saved in `evidence/LF01/leadflow.webm`. The fictional interiors are AI-generated. Inter, Lucide, llama.cpp, Qwen and all packaged dependencies are third-party components under their own licenses.
