"""Local operator integration. A project ID is never a tenant access token."""

from typing import Literal

import httpx
from pydantic import BaseModel, Field

URL = "http://127.0.0.1:8260/api/integrations/leadflow"


def deliver(data, output):
    expected = {
        key: data[key] for key in ("reference", "tenant", "email", "agent", "stage")
    }
    expected.update(home=data["name"], start=str(data["won_on"]))
    if data["stage"] != "Won" or expected != output.get("handoff"):
        raise ValueError("Unexpected conversion payload")
    response = httpx.post(
        URL, json=expected, headers={"X-Onboard": "local"}, timeout=6, trust_env=False
    )
    response.raise_for_status()
    receipt = response.json()
    ref = data["reference"]
    if receipt != {"reference": ref, "id": "lf-" + ref.lower()}:
        raise ValueError("Unexpected project receipt")
    return {
        "project": receipt["id"],
        "event": output["event"],
        "execution": output["execution"],
    }


class Progress(BaseModel):
    reference: str
    phase: str = Field(pattern="^[A-Za-z ]{1,24}$")
    invite: Literal["queued", "running", "failed", "done"]
    completed: int
    total: int
    pending: int


def status(ref, project):
    try:
        response = httpx.get(URL + "/" + project, timeout=2, trust_env=False)
        response.raise_for_status()
        result = Progress.model_validate(response.json())
        if result.reference == ref:
            return result
    except (httpx.HTTPError, ValueError):
        pass
    return {"offline": True}
