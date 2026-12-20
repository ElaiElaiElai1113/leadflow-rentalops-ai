"""Durable dispatch. OnboardNow reconciles external writes by lead reference."""

import json
import logging
from datetime import datetime
from zoneinfo import ZoneInfo

import httpx
from psycopg.types.json import Jsonb

from . import agent, db, onboarding
from .intake import enqueue, record

TZ = ZoneInfo("Asia/Manila")
TEAM = ["Maris Co", "Alex Tan", "Luis Reyes"]
KINDS = (
    "intake",
    "crm",
    "assign",
    "draft",
    "calendar",
    "reminder",
    "report",
    "recovery",
    "onboarding",
)
VIEW = """select l.*,c.won_on,c.onboarding_id,c.preferences,c.request,c.stage,c.agent,c.summary,c.model,c.draft,
c.approved,c.replied,c.due,c.reminder,c.updated,h.name,h.area,h.rent,h.notes,h.lease,h.available,
v.slot,v.title,v.booking_id,d.synced,d.stage as crm_stage
from lf.cases c join rentalops.leads l using(reference) join rentalops.homes h on h.id=l.home_id
left join lf.calendar v on v.reference=l.reference left join lf.deals d on d.reference=l.reference"""
LOG = logging.getLogger("leadflow")


def one(c, ref, lock=False):
    return c.execute(
        VIEW + " where l.reference=%s" + (" for update of c" if lock else ""), (ref,)
    ).fetchone()


def report(c):
    return {
        "stages": c.execute(
            "select stage,count(*) as count from lf.cases group by stage order by stage"
        ).fetchall(),
        **c.execute("""select
        (select count(*) from rentalops.leads where (created at time zone 'Asia/Manila')::date=(now() at time zone 'Asia/Manila')::date) as today,
        (select count(*) from lf.calendar where slot>now()) as upcoming,
        (select count(*) from lf.cases where due<=now() and not replied and stage='Contacted') as overdue""").fetchone(),
    }


def schedule(c):
    day = datetime.now(TZ).date()
    enqueue(c, None, "report", dedup="daily-" + str(day))
    for r in c.execute("""select reference,approved from lf.cases where due<=now() and not replied
        and stage='Contacted' and reminder is null"""):
        enqueue(
            c,
            r["reference"],
            "reminder",
            dedup="due-" + r["reference"] + str(r["approved"]),
        )


def prepare(c, job):
    ref, kind = job["reference"], job["kind"]
    if kind == "report":
        return report(c)
    if kind == "recovery":
        return c.execute(
            "select id,kind,attempts from lf.jobs where id=%s",
            (int(job["dedup"].split("-")[1]),),
        ).fetchone()
    data = one(c, ref)
    if kind == "onboarding":
        return {
            k: data[k]
            for k in (
                "reference",
                "tenant",
                "email",
                "name",
                "agent",
                "stage",
                "won_on",
            )
        }
    if kind == "calendar" and (
        not data["slot"]
        or data["title"] is not None
        or job.get("dedup") != "booking-" + str(data["booking_id"])
    ):
        return None
    if kind == "assign":
        counts = {
            r["agent"]: r["n"]
            for r in c.execute(
                "select agent,count(*) n from lf.cases where agent is not null and stage not in ('Closed','Won') group by agent"
            )
        }
        data["loads"] = {a: counts.get(a, 0) for a in TEAM}
    return data


def run_flow(job, data):
    kind = job["kind"]
    if kind not in KINDS:
        raise ValueError("Unknown workflow")
    if job["simulate"]:
        raise ConnectionError("Simulated CRM outage")
    resp = httpx.post(
        "http://127.0.0.1:5689/webhook/leadflow-" + kind,
        json={
            "event": str(job["id"]),
            "data": json.loads(json.dumps(data, default=str)),
        },
        timeout=12,
        trust_env=False,
    )
    resp.raise_for_status()
    out = resp.json()
    if out.get("event") != str(job["id"]) or not out.get("execution"):
        raise ValueError("Invalid n8n receipt")
    if kind == "intake":
        out["summary"], out["model"] = summarize(data, out["summary"])
    if kind == "draft":
        line = compose_opening(data)
        if line:
            out["draft"] = out["draft"].replace("\n\n", "\n\n" + line + " ", 1)
            out["opening"] = agent.MODEL
    return out


def compose_opening(data):
    # Ask the small model only for an acknowledgement. Facts, prices and scheduling stay deterministic.
    try:
        answer = agent.client.chat.completions.create(
            model=agent.MODEL,
            temperature=0,
            max_tokens=32,
            messages=[
                {
                    "role": "system",
                    "content": "Reply with one short sentence starting with Thank you for. Acknowledge the renter's question. Do not greet, answer the question, promise a booking, or include details or names.",
                },
                {"role": "user", "content": data["summary"]},
            ],
        )
        # Model text can include invented availability after a valid greeting.
        # Only a complete, approved acknowledgement may reach the draft.
        line = answer.choices[0].message.content.strip().partition(".")
        if line[1] and line[0] in {
            "Thank you for your inquiry",
            "Thank you for reaching out",
            "Thank you for your interest",
            "Thank you for getting in touch",
        }:
            return line[0] + "."
    except Exception:  # noqa: BLE001 - optional inference must not block deterministic results
        LOG.warning("Using the template opening")
    return None


def summarize(data, facts):
    # Use the model for a short handoff. Persist the exact filters separately.
    note = {
        "Viewing": "I would like to tour this home. Can you offer viewing times?",
        "Details": "Can you tell me more about this property?",
        "Lease terms": "How long is the minimum lease?",
    }[data["request"]]
    try:
        reply = agent.client.chat.completions.create(
            model=agent.MODEL,
            temperature=0,
            max_tokens=52,
            messages=[
                {
                    "role": "system",
                    "content": "Write a single short sentence in third person explaining what this renter asks for. Start with The renter. Do not answer or invent any details.",
                },
                {"role": "user", "content": note},
            ],
        )
        line = reply.choices[0].message.content.strip()
        terms = {
            "Viewing": ("tour", "visit", "view"),
            "Details": ("detail", "information", "more"),
            "Lease terms": ("lease", "duration"),
        }
        if (
            line.startswith("The renter")
            and line.endswith(".")
            and len(line) < 180
            and any(t in line.lower() for t in terms[data["request"]])
            and not any(ch.isdigit() for ch in line)
        ):
            return line, agent.MODEL
    except Exception:  # noqa: BLE001 - optional inference must not block deterministic results
        LOG.warning("Using structured summary because local inference failed")
    return facts, "Structured fallback"


def notify(c, ref, channel, recipient, body):
    c.execute(
        "insert into lf.messages(reference,channel,recipient,body) values(%s,%s,%s,%s)",
        (ref, channel, recipient, body),
    )


def apply(c, job, out):
    ref, kind = job["reference"], job["kind"]
    r = one(c, ref, True) if ref else None
    if kind == "onboarding":
        c.execute(
            "update lf.cases set onboarding_id=%s,updated=now() where reference=%s",
            (out["project"], ref),
        )
        record(c, ref, "Tenant portal created in OnboardNow")
    elif kind == "intake":
        c.execute(
            "update lf.cases set summary=%s,model=%s where reference=%s",
            (out["summary"], out["model"], ref),
        )
        enqueue(c, ref, "assign")
        record(c, ref, "Inquiry summarized · " + out["model"])
    elif kind == "assign":
        if out["agent"] not in TEAM:
            raise ValueError("Unknown agent")
        c.execute(
            "update lf.cases set agent=%s where reference=%s", (out["agent"], ref)
        )
        notify(c, ref, "Team", out["agent"], out["notice"])
        record(c, ref, "Assigned to " + out["agent"])
        enqueue(c, ref, "crm")
        enqueue(c, ref, "draft")
    elif kind == "crm":
        if (out["contact"], out["deal"]) != (r["email"], ref):
            raise ValueError("Contact mismatch")
        # Re-read under lock. An older retry can never roll a deal back.
        c.execute(
            "insert into lf.contacts values(%s,%s) on conflict do nothing",
            (r["email"], r["tenant"]),
        )
        c.execute(
            """insert into lf.deals(reference,email,stage,agent) values(%s,%s,%s,%s)
            on conflict(reference) do update set stage=excluded.stage,agent=excluded.agent,synced=now()""",
            (ref, r["email"], r["stage"], r["agent"]),
        )
        record(c, ref, "Local CRM updated · " + r["stage"])
    elif kind == "draft":
        c.execute(
            "update lf.cases set draft=%s where reference=%s and approved is null",
            (out["draft"], ref),
        )
        record(c, ref, "Reply prepared for review")
    elif kind == "calendar":
        if out.get("cancelled") or str(r["slot"]) != out["slot"]:
            return
        # Check again after the webhook, even when the replacement uses the exact same slot.
        claimed = c.execute(
            """update lf.calendar set title=%s where reference=%s and title is null
                and 'booking-' || booking_id::text=%s returning booking_id""",
            (out["title"], ref, job["dedup"]),
        ).fetchone()
        if claimed:
            notify(
                c,
                ref,
                "Calendar",
                r["agent"],
                out["title"]
                + " · "
                + r["slot"].astimezone(TZ).strftime("%d %b %H:%M PHT"),
            )
            record(c, ref, "Calendar invitation prepared")
    elif kind == "reminder":
        if (
            out["reminder"]
            and not r["replied"]
            and r["stage"] == "Contacted"
            and r["due"]
            and not r["reminder"]
        ):
            c.execute(
                "update lf.cases set reminder=%s where reference=%s",
                (out["reminder"], ref),
            )
            notify(c, ref, "Team", r["agent"], out["reminder"])
            record(c, ref, "Follow-up reminder created")
    elif kind == "report":
        notify(c, None, "Report", "Leasing team", out["report"])
    elif kind == "recovery":
        notify(c, ref, "Incident", "Operations", out["notice"])
        record(c, ref, "Recovery alert logged")


def failed(job, exc):
    ref = job["reference"]
    reason = (
        "Simulated CRM outage"
        if job["simulate"]
        else type(exc).__name__ + " · check local services"
    )
    with db.connect() as c:
        final = job["attempts"] >= 3
        changed = c.execute(
            """update lf.jobs set state=%s,error=%s,ready=now()+%s * interval '1 second'
            where id=%s and attempts=%s and state='running' returning id""",
            (
                "failed" if final else "queued",
                reason,
                2 ** min(job["attempts"], 5),
                job["id"],
                job["attempts"],
            ),
        ).fetchone()
        if not changed:
            return
        record(c, ref, f"{job['kind']} attempt {job['attempts']} · {reason}")
        if final and job["kind"] != "recovery":
            enqueue(c, ref, "recovery", dedup="alert-" + str(job["id"]))


def step():
    with db.connect() as c:
        job = c.execute("""update lf.jobs set state='running',attempts=attempts+1,ready=now()+interval '90 seconds'
          where id=(select id from lf.jobs where state in ('queued','running') and ready<=now()
          order by ready,id limit 1 for update skip locked) returning *""").fetchone()
    if not job:
        return False
    try:
        with db.connect() as c:
            data = prepare(c, job)
        out = run_flow(job, data) if data is not None else {"cancelled": True}
        if job["kind"] == "onboarding":
            out = onboarding.deliver(data, out)
        with db.connect() as c:
            active = c.execute(
                "select id from lf.jobs where id=%s and attempts=%s and state='running' for update",
                (job["id"], job["attempts"]),
            ).fetchone()
            if active:
                apply(c, job, out)
                c.execute(
                    "update lf.jobs set state='done',error=null,finished=now(),output=%s where id=%s",
                    (Jsonb(out), job["id"]),
                )
    except Exception as exc:  # noqa: BLE001 - isolate and record every failed job
        LOG.warning("Job %s: %s", job["id"], type(exc).__name__)
        failed(job, exc)
    return True


def worker(stop):
    import time

    next_check = 0
    while not stop.is_set():
        try:
            if time.monotonic() >= next_check:
                with db.connect() as c:
                    schedule(c)
                next_check = time.monotonic() + 30
            if not step():
                stop.wait(1)
        except Exception:
            LOG.exception("Worker paused")
            stop.wait(5)
