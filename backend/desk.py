"""Single-user local workspace. All side effects stay in the demo database."""

from datetime import datetime, timedelta
from typing import Literal

import psycopg
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict

from . import db, onboarding
from .flows import TZ, VIEW, notify, one
from .intake import enqueue, record

router = APIRouter(prefix="/api/flow")


def choices(c, r):
    times = c.execute(
        "select * from rentalops.viewings where home_id=%s order by starts",
        (r["home_id"],),
    ).fetchall()
    taken = {
        v["slot"]
        for v in c.execute(
            "select slot from lf.calendar where home_id=%s or agent=%s",
            (r["home_id"], r["agent"]),
        )
    }
    today = datetime.now(TZ).date()
    return [
        dt
        for n in range(1, 15)
        for t in times
        if (day := today + timedelta(days=n)).isoweekday() == t["day_of_week"]
        and (dt := datetime.combine(day, t["starts"], tzinfo=TZ)) not in taken
    ][:4]


@router.get("")
def overview():
    with db.connect() as c:
        return {
            "leads": c.execute(VIEW + " order by l.created desc").fetchall(),
            "activity": c.execute(
                "select * from lf.activity order by id desc limit 250"
            ).fetchall(),
            "jobs": c.execute(
                """select * from lf.jobs where state!='done' or id in (select id from lf.jobs order by id desc limit 300) order by (state!='done') desc,id desc"""
            ).fetchall(),
            "messages": c.execute(
                "select * from lf.messages order by id desc limit 150"
            ).fetchall(),
        }


@router.get("/onboarding/{ref}")
def progress(ref: str):
    with db.connect() as c:
        r = one(c, ref)
        if not r or not r["onboarding_id"]:
            raise HTTPException(404, "No linked project")
    return onboarding.status(ref, r["onboarding_id"])


@router.get("/slots/{ref}")
def slots(ref: str):
    with db.connect() as c:
        r = one(c, ref)
        if not r:
            raise HTTPException(404, "Unknown inquiry")
        return (
            choices(c, r)
            if r["stage"] not in ("Won", "Closed") and r["available"] and r["agent"]
            else []
        )


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal[
        "approve",
        "stage",
        "book",
        "reply",
        "simulate",
        "sync",
        "report",
        "replay",
        "overdue",
    ]
    reference: str | None = None
    stage: Literal["New", "Contacted", "Application", "Closed", "Won"] | None = None
    slot: datetime | None = None
    job: int | None = None


def conflict(msg):
    raise HTTPException(409, msg)


@router.post("")
def change(req: Action):
    ref = req.reference
    a = req.action
    with db.connect() as c:
        if a == "report":
            enqueue(c, None, "report")
            return "Report queued"
        if a == "replay":
            row = c.execute(
                """update lf.jobs set state='queued',ready=now(),simulate=false,attempts=0,error=null
              where id=%s and state='failed' returning reference""",
                (req.job,),
            ).fetchone()
            if not row:
                conflict("Only failed runs can be replayed.")
            record(c, row["reference"], f"Replay requested for run #{req.job}")
            return "Replay queued"
        r = one(c, ref, True)
        if not r:
            raise HTTPException(404, "Unknown inquiry")
        if a in ("simulate", "sync"):
            enqueue(c, ref, "crm", simulate=a == "simulate")
            return "CRM outage test started" if a == "simulate" else "Sync queued"
        if not r["agent"]:
            conflict("Wait for assignment before making changes.")
        if a == "stage" and req.stage == r["stage"]:
            return "Stage unchanged"
        if r["stage"] == "Won":
            conflict("This tenant is already in onboarding.")
        if a == "approve":
            if not r["draft"] or r["approved"] or r["stage"] != "New" or r["replied"]:
                conflict("This draft is no longer pending review.")
            c.execute(
                """update lf.cases set approved=now(),stage='Contacted',due=now()+interval '1 day',updated=now()
             where reference=%s""",
                (ref,),
            )
            notify(c, ref, "Email preview", r["email"], r["draft"])
            message = "Reply approved · saved to local outbox"
        elif a == "book":
            if (
                r["stage"] == "Closed"
                or r["slot"]
                or not r["available"]
                or req.slot not in choices(c, r)
            ):
                conflict("Slot unavailable. Refresh and pick another time.")
            try:
                booking = c.execute(
                    "insert into lf.calendar(reference,home_id,agent,slot) values(%s,%s,%s,%s) returning booking_id",
                    (ref, r["home_id"], r["agent"], req.slot),
                ).fetchone()
            except psycopg.errors.UniqueViolation:
                conflict("Slot taken. Refresh and choose a different time.")
            c.execute(
                "update lf.cases set stage='Viewing',due=null,reminder=null,updated=now() where reference=%s",
                (ref,),
            )
            enqueue(c, ref, "calendar", dedup="booking-" + str(booking["booking_id"]))
            message = "Viewing booked · " + req.slot.astimezone(TZ).strftime(
                "%d %b at %H:%M PHT"
            )
        elif a == "stage":
            if not req.stage or (
                req.stage == "New" and (r["approved"] or r["replied"])
            ):
                conflict("Contact history is retained. Select a later stage.")
            if req.stage == "Won":
                if not r["available"]:
                    conflict("Choose an available property before starting onboarding.")
                c.execute(
                    "update lf.cases set won_on=%s where reference=%s",
                    (datetime.now(TZ).date(), ref),
                )
                enqueue(c, ref, "onboarding", dedup="onboard-" + ref)
                record(c, ref, "OnboardNow move-in queued")
            if r["slot"]:
                c.execute("delete from lf.calendar where reference=%s", (ref,))
                record(c, ref, "Viewing removed from calendar")
            c.execute(
                """update lf.cases set stage=%s,due=null,reminder=null,updated=now() where reference=%s""",
                (req.stage, ref),
            )
            message = "Stage changed to " + req.stage
        elif a == "reply":
            c.execute(
                """update lf.cases set replied=true,due=null,reminder=null,updated=now(),
              stage=case when stage='New' then 'Contacted' else stage end where reference=%s""",
                (ref,),
            )
            message = "Reply logged · reminders stopped"
        elif a == "overdue":
            if not r["due"] or r["replied"] or r["stage"] != "Contacted":
                conflict("No pending follow-up.")
            c.execute(
                "update lf.cases set due=now()-interval '1 second' where reference=%s",
                (ref,),
            )
            enqueue(c, ref, "reminder", dedup="due-" + ref + str(r["approved"]))
            message = "Simulated a missed reply"
        record(c, ref, message)
        if a != "overdue":
            enqueue(c, ref, "crm")
        return message
