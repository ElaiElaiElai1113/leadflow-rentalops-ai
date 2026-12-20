"""Add a few fictional examples through the same endpoints as the two interfaces."""

import time

import httpx

client = httpx.Client(base_url="http://127.0.0.1:8193/api", timeout=12, trust_env=False)


def post(route, **data):
    response = client.post(route, json=data)
    response.raise_for_status()
    return response.json()


def add(code, home, request, stage):
    info = {"contact": code, "selected": home, "request": request}
    preview = post("/chat", text="Register interest", action="lead", **info)
    receipt = post(
        "/chat", text="Confirm", action="confirm", proposal=preview["proposal"], **info
    )["receipt"]
    ref = receipt["reference"]
    if receipt["existing"]:
        return
    for _ in range(80):
        items = client.get("/flow").json()["leads"]
        lead = next(r for r in items if r["reference"] == ref)
        if lead["draft"]:
            break
        time.sleep(0.5)
    else:
        raise RuntimeError("Check n8n and replay failed jobs in Automations")
    print(ref, lead["model"], lead["summary"], flush=True)
    if stage == "New":
        return
    post("/flow", reference=ref, action="approve")
    if stage == "Viewing":
        slot = client.get("/flow/slots/" + ref).json()[0]
        post("/flow", reference=ref, action="book", slot=slot)
    elif stage == "Overdue":
        post("/flow", reference=ref, action="overdue")
    elif stage != "Contacted":
        post("/flow", reference=ref, action="stage", stage=stage)


if __name__ == "__main__":
    for sample in [
        ("AT", 4, "Lease terms", "Closed"),
        ("JL", 6, "Details", "Contacted"),
        ("NC", 7, "Viewing", "Viewing"),
        ("KO", 11, "Details", "Application"),
        ("LF", 5, "Details", "Overdue"),
        ("RY", 8, "Viewing", "Viewing"),
        ("ID", 12, "Lease terms", "New"),
        ("BT", 2, "Viewing", "New"),
    ]:
        add(*sample)
    post("/flow", action="report")
