"""Run with local services up. Writes target an isolated disposable database."""

import uuid
from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from fastapi.testclient import TestClient

from backend import agent, db, main
from backend.agent import DETAIL, LEAD, SEARCH, VIEW

api = TestClient(main.app)
example = "I need a pet-friendly apartment in Davao City with parking. My budget is ₱20,000 a month."


@pytest.fixture(scope="module", autouse=True)
def isolated():
    name = "test_" + uuid.uuid4().hex
    with db.connect() as admin:
        admin.autocommit = True
        admin.execute(f"create database {name}")

        def connection():
            return psycopg.connect(
                host="127.0.0.1",
                port=db.PORT,
                user="rentalops",
                dbname=name,
                password=(db.LOCAL / "pg-password").read_text().strip(),
                row_factory=db.dict_row,
            )

        try:
            with connection() as c:
                for file in [
                    *sorted((db.ROOT / "supabase/migrations").glob("*.sql")),
                    db.ROOT / "supabase/seed.sql",
                ]:
                    c.execute(file.read_text(encoding="utf8"))
            with pytest.MonkeyPatch.context() as m:
                m.setattr(main, "connect", connection)
                m.setattr(db, "connect", connection)
                yield
        finally:
            admin.execute(f"drop database {name}")


def ask(text, **params):
    r = api.post("/api/chat", json=dict(text=text, **params))
    assert r.status_code == 200, r.text
    return r.json()


def test_search():
    r = ask(example)
    assert r["trace"]["tool"] == SEARCH
    assert r["trace"]["args"] == {"rent": 20000, "pets": True, "parking": True}
    assert [h["id"] for h in r["homes"]] == [1, 2, 3]
    assert len(api.get("/api/homes").json()) == 12
    assert ask("Show me apartments under 10k")["homes"] == []
    assert agent.preferences("below PHP18500", agent.Filters())["rent"] == 18499
    assert agent.preferences("only Matina", agent.Filters(rent=20000)) == {
        "rent": 20000,
        "area": "Matina",
    }


@pytest.mark.parametrize(
    "text,tool",
    [
        ("Compare pet policies", DETAIL),
        ("First home details", DETAIL),
        ("Tour the cheapest one", VIEW),
        ("Check viewing times", VIEW),
        ("Register interest", LEAD),
        ("Show all properties", SEARCH),
        ("Studios in Matina", SEARCH),
        ("2 bedrooms under ₱30k", SEARCH),
        ("Does it allow pets?", DETAIL),
        ("What is the lease at Acacia Residences?", DETAIL),
    ],
)
def test_local_model(text, tool):
    assert agent.choose(text, True) == tool


def test_followup():
    reply = ask("Compare pet policies", matches=[1, 2, 3])
    assert "10 kg" in reply["text"] and "15 kg" in reply["text"]
    reply = ask("Tour the cheapest one", matches=[1, 2, 3])
    assert reply["selected"] == 3 and len(set(reply["slots"])) == 3
    assert "don’t have" in ask("What is the deposit?", selected=1)["text"]
    assert "unavailable" in ask("view", action="view", selected=10)["text"]


def test_switch_to_unavailable_home():
    selected = ask("details", action="details", selected=1)["selected"]
    assert selected == 1
    blocked = ask("details", action="details", selected=10)
    assert blocked["selected"] == 10 and blocked["unavailable"]
    for text in ("Check viewing times", "Register interest"):
        response = ask(text, selected=blocked["selected"], matches=[1, 2, 3])
        assert response["selected"] == 10
        assert "unavailable" in response["text"]
        assert "profile" not in response and "slots" not in response


def test_lead_confirmation_and_duplicate():
    preview = ask("Register interest", selected=1)
    assert preview["profile"] == db.PROFILE
    for body in ({"selected": 1}, {"selected": 2, "proposal": preview["proposal"]}):
        assert (
            api.post(
                "/api/chat", json={"text": "save", "action": "confirm", **body}
            ).status_code
            == 409
        )
    assert ask("lead", selected=10, action="lead")["trace"]["output"] == {
        "available": False
    }
    assert api.get("/api/leads").json() == []
    with ThreadPoolExecutor(3) as pool:
        replies = list(
            pool.map(
                lambda i: ask(
                    "save", action="confirm", selected=1, proposal=preview["proposal"]
                ),
                range(3),
            )
        )
    assert sum(not r["receipt"]["existing"] for r in replies) == 1
    assert len(api.get("/api/leads").json()) == 1
    assert (
        api.post("/api/chat", json={"text": "save", "action": "confirm"}).status_code
        == 422
    )
    assert (
        api.post(
            "/api/chat",
            json={
                "text": "save",
                "action": "confirm",
                "selected": 1,
                "tenant": "Other",
            },
        ).status_code
        == 422
    )


def test_rollback(monkeypatch):
    token = ask("lead", action="lead", selected=2)["proposal"]

    def fail(db, home_id):
        db.execute(
            "insert into rentalops.leads values ('FAIL', 2, 'Synthetic', 'fixture@example.com')"
        )
        raise RuntimeError("test failure")

    with monkeypatch.context() as m:
        m.setattr(main, "sheet_register", fail)
        response = api.post(
            "/api/chat",
            json={
                "text": "save",
                "action": "confirm",
                "selected": 2,
                "proposal": token,
            },
        )
        assert response.status_code == 503 and response.json()["trace"]["failed"]
    assert not any(l["reference"] == "FAIL" for l in api.get("/api/leads").json())
    assert (
        ask("retry", action="confirm", selected=2, proposal=token)["receipt"][
            "existing"
        ]
        is False
    )


def test_model_error(monkeypatch):
    def fail(*args):
        raise TimeoutError()

    monkeypatch.setattr(agent, "choose", fail)
    response = api.post("/api/chat", json={"text": "Hello there"})
    assert response.status_code == 503 and "model" in response.json()["error"]
    assert ask("details", action="details", selected=1)["detail"]["id"] == 1


def test_outbox(monkeypatch):
    base = {"action": "lead", "selected": 4, "contact": "JL"}
    token = ask("preview", **base)["proposal"]
    assert (
        api.post(
            "/api/chat",
            json={
                "text": "save",
                "selected": 4,
                "action": "confirm",
                "proposal": token,
            },
        ).status_code
        == 409
    )
    assert (
        api.post(
            "/api/chat",
            json={"text": "preview", "selected": 4, "action": "lead", "contact": "ZZ"},
        ).status_code
        == 422
    )
    payload = dict(
        base,
        action="confirm",
        proposal=token,
        request="Viewing",
        filters={"rent": 17000},
    )

    def fail(*args):
        raise RuntimeError("event unavailable")

    with monkeypatch.context() as m:
        m.setattr(main, "capture", fail)
        assert (
            api.post("/api/chat", json=dict(text="save", **payload)).status_code == 503
        )
    assert not any(l["home_id"] == 4 for l in api.get("/api/leads").json())
    with ThreadPoolExecutor(4) as pool:
        receipts = list(pool.map(lambda i: ask("save", **payload)["receipt"], range(4)))
    assert sum(not r["existing"] for r in receipts) == 1
    with main.connect() as c:
        assert c.execute(
            "select preferences,request,kind from lf.cases join lf.jobs using(reference) where reference='LEAD-004-JL'"
        ).fetchall() == [
            {"preferences": {"rent": 17000}, "request": "Viewing", "kind": "intake"}
        ]


def test_workflow_contracts():
    from backend import flows

    case = {
        "tenant": "Test Renter",
        "email": "test@example.com",
        "name": "The Grove Loft",
        "reference": "demo",
        "request": "Viewing",
        "preferences": {"rent": 20000},
        "agent": flows.TEAM[0],
        "loads": {flows.TEAM[0]: 0},
        "area": "Lanang",
        "rent": 19500,
        "lease": 6,
        "notes": "Furnished.",
        "stage": "Contacted",
        "slot": "2027-02-02T09:00:00+08:00",
        "replied": False,
        "due": "2020-01-01T00:00:00Z",
        "stages": [{"stage": "New", "count": 1}],
        "today": 1,
        "upcoming": 1,
        "overdue": 1,
        "id": 1,
        "kind": "crm",
        "attempts": 3,
        "summary": "The renter requests a viewing.",
    }
    results = {
        k: flows.run_flow(
            {"kind": k, "id": 77, "simulate": False},
            {**case, "stage": "Won", "won_on": "2026-12-21"}
            if k == "onboarding"
            else case,
        )
        for k in flows.KINDS
    }
    assert len({v["execution"] for v in results.values()}) == 9
    assert results["onboarding"]["handoff"]["home"] == case["name"]
    assert results["intake"]["summary"]
    assert results["assign"]["agent"] == case["agent"]
    assert "19,500" in results["draft"]["draft"]
    assert results["crm"]["deal"] == "demo" and results["calendar"]["title"]
    assert "No reply" in results["reminder"]["reminder"]
    assert "1 new today" in results["report"]["report"]
    assert "3 attempts" in results["recovery"]["notice"]


def test_approval_booking_and_retry():
    from backend import flows

    def create(code):
        token = ask("preview", action="lead", contact=code, selected=8)["proposal"]
        return ask("save", action="confirm", selected=8, proposal=token, contact=code)[
            "receipt"
        ]["reference"]

    refs = [create("KL"), create("TS")]
    with db.connect() as c:
        for ref in refs:
            c.execute(
                "update lf.cases set agent='Alex Tan',draft='Local draft' where reference=%s",
                (ref,),
            )

    def change(ref, action, **extra):
        return api.post("/api/flow", json=dict(reference=ref, action=action, **extra))

    with ThreadPoolExecutor(2) as pool:
        assert sorted(
            pool.map(lambda i: change(refs[0], "approve").status_code, range(2))
        ) == [200, 409]
    assert change(refs[0], "overdue").is_success
    assert change(refs[0], "reply").is_success
    with db.connect() as c:
        flows.apply(
            c, {"reference": refs[0], "kind": "reminder"}, {"reminder": "stale"}
        )
        assert (
            c.execute(
                "select count(*) n from lf.messages where reference=%s", (refs[0],)
            ).fetchone()["n"]
            == 1
        )
        assert not flows.one(c, refs[0])["due"]
    slot = api.get("/api/flow/slots/" + refs[0]).json()[0]
    with ThreadPoolExecutor(2) as pool:
        assert sorted(
            pool.map(lambda ref: change(ref, "book", slot=slot).status_code, refs)
        ) == [200, 409]
    with db.connect() as c:
        booked = c.execute("select reference from lf.calendar").fetchone()["reference"]
        assert flows.one(c, booked)["stage"] == "Viewing"
        assert slot not in api.get("/api/flow/slots/" + refs[1]).json()
        row = flows.one(c, booked)
        for _ in range(2):
            flows.apply(
                c,
                {"kind": "crm", "reference": booked},
                {"contact": row["email"], "deal": booked, "stage": "New"},
            )
        assert c.execute(
            "select stage from lf.deals where reference=%s", (booked,)
        ).fetchall() == [{"stage": "Viewing"}]
    assert change(booked, "stage", stage="Closed").is_success
    with db.connect() as c:
        assert not flows.one(c, booked)["slot"]
        assert flows.prepare(c, {"kind": "calendar", "reference": booked}) is None
        job = c.execute(
            "insert into lf.jobs(kind,reference,state,attempts,simulate) values('crm',%s,'running',3,true) returning *",
            (booked,),
        ).fetchone()
    flows.failed(job, ConnectionError())
    with ThreadPoolExecutor(2) as pool:
        assert sorted(
            pool.map(
                lambda i: change(None, "replay", job=job["id"]).status_code, range(2)
            )
        ) == [200, 409]
    assert change(None, "replay", job=job["id"]).status_code == 409


def test_hallucinated_schedule_is_not_in_draft(monkeypatch):
    from types import SimpleNamespace

    from backend import flows

    for answer, expected in [
        (
            "Thank you for your inquiry. We offer viewings on Mondays at 10 AM.",
            "Thank you for your inquiry.",
        ),
        ("Thank you for booking Monday morning.", None),
    ]:
        reply = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=answer))]
        )
        monkeypatch.setattr(
            agent.client.chat.completions,
            "create",
            lambda response=reply, **kw: response,
        )
        assert (
            flows.compose_opening({"summary": "The renter requests a viewing."})
            == expected
        )


def test_cancel_rebook_and_replay():
    from backend import flows

    home = 9
    contact = "EG"
    preview = ask("preview", action="lead", selected=home, contact=contact)
    ref = ask(
        "save",
        action="confirm",
        selected=home,
        contact=contact,
        proposal=preview["proposal"],
    )["receipt"]["reference"]
    with db.connect() as c:
        c.execute("update lf.cases set agent='Maris Co' where reference=%s", (ref,))

    def chat_slots():
        return ask("view", action="view", selected=home)["slots"]

    def book(slot):
        assert api.post(
            "/api/flow", json={"reference": ref, "action": "book", "slot": slot}
        ).is_success
        with db.connect() as c:
            return c.execute(
                "select * from lf.jobs where reference=%s and kind='calendar' order by id desc limit 1",
                (ref,),
            ).fetchone()

    initial = chat_slots()
    slot = api.get("/api/flow/slots/" + ref).json()[0]
    old = book(slot)
    hidden = initial[0] not in chat_slots()
    with db.connect() as c:
        old_time = str(flows.prepare(c, old)["slot"])
    assert api.post(
        "/api/flow", json={"reference": ref, "action": "stage", "stage": "Contacted"}
    ).is_success
    assert chat_slots() == initial
    current = book(slot)
    with db.connect() as c:
        skipped = flows.prepare(c, old) is None
        flows.apply(c, old, {"slot": old_time, "title": "Stale invitation"})
        fresh = flows.prepare(c, current)
        for _ in range(2):
            flows.apply(
                c, current, {"slot": str(fresh["slot"]), "title": "Current invitation"}
            )
        notices = c.execute(
            "select body from lf.messages where reference=%s and channel='Calendar'",
            (ref,),
        ).fetchall()
        assert (hidden, skipped, len(notices)) == (True, True, 1)
        assert notices[0]["body"].startswith("Current invitation")


def test_won_is_terminal_and_replay_safe(monkeypatch):
    import httpx

    from backend import flows, onboarding

    token = ask("preview", action="lead", contact="EG", selected=1)["proposal"]
    ref = ask("save", action="confirm", selected=1, proposal=token, contact="EG")[
        "receipt"
    ]["reference"]

    def stage(value):
        return api.post(
            "/api/flow", json={"reference": ref, "action": "stage", "stage": value}
        )

    assert stage("Won").status_code == 409
    with db.connect() as c:
        c.execute("update lf.cases set agent='Luis Reyes' where reference=%s", (ref,))
    assert stage("Closed").is_success
    with db.connect() as c:
        assert not c.execute(
            "select id from lf.jobs where kind='onboarding'"
        ).fetchall()
    with ThreadPoolExecutor(4) as pool:
        assert all(r.is_success for r in pool.map(stage, ["Won"] * 4))
    assert stage("Application").status_code == 409
    assert api.get("/api/flow/slots/" + ref).json() == []
    with db.connect() as c:
        rows = c.execute("select * from lf.jobs where kind='onboarding'").fetchall()
        assert len(rows) == 1
        job = rows[0]
        data = flows.prepare(c, job)
    out = flows.run_flow(job, data)
    sent = []

    def send(url, **kwargs):
        assert url == onboarding.URL
        sent.append(kwargs["json"])
        if len(sent) == 1:
            raise httpx.ReadTimeout("missing receipt")
        return httpx.Response(
            200,
            json={"id": "lf-" + ref.lower(), "reference": ref},
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(httpx, "post", send)
    with pytest.raises(ValueError):
        onboarding.deliver(data, {**out, "handoff": {}})
    with pytest.raises(httpx.ReadTimeout):
        onboarding.deliver(data, out)
    receipt = onboarding.deliver(data, out)
    assert sent[0] == sent[1] and "email" not in receipt
    with db.connect() as c:
        flows.apply(c, job, receipt)
        assert flows.one(c, ref)["onboarding_id"] == receipt["project"]
    monkeypatch.setattr(
        httpx,
        "get",
        lambda *a, **kw: httpx.Response(
            404, request=httpx.Request("GET", onboarding.URL)
        ),
    )
    assert api.get("/api/flow/onboarding/" + ref).json() == {"offline": True}
