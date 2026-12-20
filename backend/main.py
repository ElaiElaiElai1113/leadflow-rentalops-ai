import logging
import secrets
from time import perf_counter

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import FileResponse, JSONResponse

from . import agent, desk
from .agent import DETAIL, LEAD, SEARCH, VIEW, Request, elapsed
from .db import ROOT, connect, search, sheet_register
from .intake import PROFILES, capture

app = FastAPI(docs_url=None, redoc_url=None)
proposals = {(i, k): secrets.token_urlsafe(24) for i in range(1, 13) for k in PROFILES}


@app.get("/api/profiles")
def profiles():
    return PROFILES


app.include_router(desk.router)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
)
log = logging.getLogger("rentalops")


@app.get("/api/homes")
def homes():
    with connect() as db:
        return db.execute("select * from rentalops.homes order by id").fetchall()


@app.get("/api/leads")
def leads():
    with connect() as db:
        return db.execute("""select l.*, h.name from rentalops.leads l
                          join rentalops.homes h on l.home_id=h.id order by created desc""").fetchall()


def slots(db, home_id):
    open_times = desk.choices(db, {"home_id": home_id, "agent": None})
    return [
        dt.strftime("%a, %b %d") + " \u00b7 " + dt.strftime("%I:%M %p").lstrip("0")
        for dt in open_times[:3]
    ]


def facts(home, text):
    if not home["available"]:
        return home["name"] + " is currently unavailable."
    parking = "One parking space included." if home["parking"] else "No parking space."
    pet = home["notes"].split(". ", 1)[-1] if home["pets"] else "No pets allowed."
    rent = f"₱{home['rent']:,}/month"
    s = text.lower()
    if any(
        w in s
        for w in (
            "utilities",
            "electricity",
            "water bill",
            "wifi",
            "wi-fi",
            "internet",
            "pool",
            "deposit",
            "fees",
            "security",
            "elevator",
            "gym",
            "aircon",
            "air conditioning",
        )
    ):
        return f"{home['name']} — I don’t have that information in this listing."
    if any(w in s for w in ("pet", "dog", "cat")):
        answer = pet + (" " + parking if "parking" in s else "")
    elif "parking" in s:
        answer = parking
    elif "lease" in s:
        answer = f"Minimum lease of {home['lease']} months."
    else:
        answer = (
            f"{rent} · {home['lease']}-month minimum. {home['notes']} {parking}"
            + ("" if home["pets"] else " No pets allowed.")
        )
    return f"{home['name']} — {answer}"


def execute(db, req, tool, trace):
    inventory = db.execute("select * from rentalops.homes order by id").fetchall()
    home_id = agent.target(req, inventory)
    home = next((h for h in inventory if h["id"] == home_id), None)
    result = {}
    if tool == "clarify":
        return {
            "text": "I can search Davao rentals, compare units or suggest viewing times. What’s your monthly budget?"
        }
    if tool == SEARCH:
        filters = agent.preferences(req.text, req.filters)
        if "cheapest" in req.text.lower() and req.matches and not filters:
            filters = req.filters.model_dump(exclude_none=True)
        trace.update(args=filters)
        found = search(db, filters)
        if "cheapest" in req.text.lower() and found:
            found = [min(found, key=lambda h: h["rent"])]
        count = len(found)
        result.update(homes=found, filters=filters)
        trace["output"] = [h["name"] for h in found]
        if count:
            result["text"] = (
                f"I found {count} "
                + ("home" if count == 1 else "homes")
                + " in Davao City"
            )
            if filters.get("pets") and filters.get("parking"):
                result["text"] += " with parking that welcome pets"
            result["text"] += ". Which one would you like to explore?"
        else:
            result["text"] = (
                "No homes match those filters. Try a higher budget or a different area."
            )
        return result
    if not home and tool == DETAIL and req.matches:
        selected = [h for h in inventory if h["id"] in req.matches]
        if selected:
            trace.update(
                args={"home_ids": [h["id"] for h in selected]}, output=selected
            )
            return {"text": "\n\n".join(facts(h, req.text) for h in selected)}
    if not home:
        trace["tool"] = None
        return {"text": "Which property do you mean? Select a home or type its name."}
    trace.update(args={"home_id": home_id})
    result.update(selected=home_id, name=home["name"])
    if not home["available"]:
        trace["output"] = {"available": False}
        return {**result, "text": facts(home, req.text), "unavailable": True}
    if tool == DETAIL:
        trace["output"] = home
        result.update(text=facts(home, req.text), detail=home)
    elif tool == VIEW:
        times = slots(db, home_id)
        trace["output"] = times
        result.update(
            slots=times,
            text=(
                f"Viewing options for {home['name']} in Philippine time. No booking has been made."
                if times
                else "There are no open slots in the next two weeks."
            ),
        )
    elif tool == LEAD:
        if req.action != "confirm":
            trace.update(tool=None, proposal=LEAD)
            result.update(
                profile=PROFILES[req.contact],
                proposal=proposals[home_id, req.contact],
                text=f"Save this fictional inquiry for {home['name']} and search preferences to LeadFlow? No messages will be sent.",
            )
        else:
            receipt = (
                sheet_register(db, home_id)
                if req.contact == "MR"
                else sheet_register(db, home_id, req.contact)
            )
            if not receipt["existing"]:
                capture(
                    db,
                    receipt["reference"],
                    req.filters.model_dump(exclude_none=True),
                    req.request,
                )
            trace["output"] = receipt
            result.update(
                receipt=receipt,
                text=("Already saved" if receipt["existing"] else "Saved")
                + f" — {receipt['reference']} for {home['name']}.",
            )
    return result


@app.post("/api/chat")
def chat(req: Request):
    if not req.text.strip() or (req.action and not req.selected):
        raise HTTPException(
            422, "Provide a message and select a home for direct actions."
        )
    if req.contact not in PROFILES:
        raise HTTPException(422, "Select a sample contact.")
    if req.action == "confirm" and req.proposal != proposals[req.selected, req.contact]:
        return JSONResponse(
            {
                "error": "Please register interest again to preview this lead before confirming."
            },
            409,
        )
    start = perf_counter()
    greeting = not req.action and agent.greeting(req.text)
    trace = {
        "source": "Interface" if req.action else "Greeting" if greeting else agent.MODEL
    }
    try:
        tool = (
            {"details": DETAIL, "view": VIEW, "lead": LEAD, "confirm": LEAD}[req.action]
            if req.action
            else "clarify"
            if greeting
            else agent.choose(req.text, bool(req.matches or req.selected))
        )
        trace.update(
            decision=tool,
            decision_ms=elapsed(start),
            tool=None if tool == "clarify" else tool,
        )
        before = perf_counter()
        with connect() as db:
            result = execute(db, req, tool, trace)
        trace.update(duration=elapsed(before), total=elapsed(start))
        return {**result, "trace": trace}
    except ValueError:
        return JSONResponse(
            {
                "error": "I couldn’t interpret that request. Try a shorter message or a smaller budget."
            },
            422,
        )
    except Exception:
        log.exception("Local request failed")
        trace.pop("output", None)
        trace.update(total=elapsed(start), failed=True)
        message = (
            "The local model is unavailable. Restart it or browse Properties."
            if "decision" not in trace
            else "Local tool failed. Check the local services and retry."
        )
        return JSONResponse({"error": message, "trace": trace}, 503)


@app.get("/leadflow")
def leadflow_page():
    return FileResponse(ROOT / "dist/index.html")


app.mount("/", StaticFiles(directory=ROOT / "dist", html=True, check_dir=False))
