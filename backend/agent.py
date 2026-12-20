"""One constrained LLM decision per free-text request. Writes require a UI confirmation."""

import json
import re
from time import perf_counter
from typing import Literal

from openai import OpenAI
from pydantic import BaseModel, ConfigDict, Field

MODEL = "Qwen2.5-1.5B-Instruct"
client = OpenAI(
    base_url="http://127.0.0.1:8194/v1", api_key="local", timeout=25, max_retries=0
)
SEARCH = "search_properties"
DETAIL = "get_property_details"
VIEW = "check_viewing_availability"
LEAD = "create_lead"
TOOLS = [SEARCH, DETAIL, VIEW, LEAD, "clarify"]
SYSTEM = """Route the tenant's latest request. Return the single best tool as JSON.
search_properties: find rentals, search by monthly budget, area, bedrooms, pets or parking. Refining a search counts.
get_property_details: answer about a specific property, prices, lease, pet policies, amenities or compare homes.
check_viewing_availability: propose times to tour or visit a unit.
create_lead: user wants to register interest, save contact information, or log a lead. Only proposes a lead.
clarify: unrelated input, greetings, or unsupported request.
Examples:
I need parking under 18k -> search_properties
What are the pet policies? -> get_property_details
When can I see the first one? -> check_viewing_availability
Register my interest -> create_lead
Show all listings -> search_properties
Tell me more about the first one -> get_property_details
Tour the cheapest one -> check_viewing_availability
Schedule a visit -> check_viewing_availability
Hey, hi, hello -> clarify
Good morning -> clarify
new search under 15000 -> search_properties
What is the deposit? -> get_property_details
Does it have a pool? -> get_property_details
"""


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rent: int | None = Field(None, ge=0, le=100000000)
    beds: int | None = Field(None, ge=0, le=50)
    area: Literal["Bajada", "Lanang", "Matina", "Ecoland", "Buhangin"] | None = None
    pets: bool | None = None
    parking: bool | None = None


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=500)
    contact: str = Field("MR", pattern="^[A-Z]{2}$")
    request: Literal["Viewing", "Details", "Lease terms"] = "Details"
    proposal: str | None = Field(None, max_length=64)
    selected: int | None = Field(None, ge=1, le=12)
    matches: list[int] = Field(default_factory=list, max_length=12)
    filters: Filters = Field(default_factory=Filters)
    action: Literal["details", "view", "lead", "confirm"] | None = None


def elapsed(start):
    return round((perf_counter() - start) * 1000, 2)


def greeting(text):
    return re.fullmatch(
        r"\s*(hi|hello|hey|thanks|thank you)[!.?\s]*", text, re.IGNORECASE
    )


def choose(text, has_context):
    schema = {
        "type": "object",
        "properties": {"tool": {"type": "string", "enum": TOOLS}},
        "required": ["tool"],
        "additionalProperties": False,
    }
    response = client.chat.completions.create(
        model=MODEL,
        temperature=0,
        max_tokens=40,
        messages=[
            {"role": "system", "content": SYSTEM},
            {
                "role": "user",
                "content": f"Previous results: {has_context}. Tenant: {text}",
            },
        ],
        response_format={
            "type": "json_schema",
            "json_schema": {"name": "decision", "strict": True, "schema": schema},
        },
    )
    tool = json.loads(response.choices[0].message.content)["tool"]
    if tool not in TOOLS:
        raise ValueError("Invalid tool")
    return tool


def preferences(text, previous):
    # Only forward filters supported by the inventory. Never use model-written SQL.
    s = text.lower().replace(",", "").replace("php", "").replace("’", "\u0027")
    f = (
        previous.model_dump(exclude_none=True)
        if re.search(
            r"\b(only|instead|same|those|these|also|change|what about|how about|narrow|raise|lower|make it|without|remove)\b",
            s,
        )
        else {}
    )
    budget = re.search(r"\b(\d+(?:\.\d+)?)\s*k\b|\b(\d{3,})\b", s)
    if budget:
        raw = budget[1] or budget[2]
        if len(raw) > 9:
            raise ValueError("Budget too large")
        value = int(float(raw) * 1000) if budget[1] else int(raw)
        strict = re.search(
            r"(?:under|below|less than)\s*(?:₱|php)?\s*$", s[: budget.start()]
        )
        f["rent"] = max(0, value - int(bool(strict)))
    for area in ["Bajada", "Lanang", "Matina", "Ecoland", "Buhangin"]:
        if area.lower() in s:
            f["area"] = area
    rooms = re.search(r"\b(\d{1,2}|one|two|three)[ -]?(?:br|bed)", s)
    if rooms:
        f["beds"] = int({"one": "1", "two": "2", "three": "3"}.get(rooms[1], rooms[1]))
    if "studio" in s:
        f["beds"] = 0
    for key, pattern in [
        ("pets", r"\b(?:pet|dog|cat|puppy|kitten)"),
        ("parking", r"\b(?:parking|car space|garage)"),
    ]:
        if re.search(pattern, s):
            f[key] = True
        if re.search(
            r"(?:no need for |don't need |without |remove |no |do not need )" + pattern,
            s,
        ):
            f.pop(key, None)
    return Filters(**f).model_dump(exclude_none=True)


def target(req, homes):
    text = req.text.lower()
    if req.action:
        return req.selected
    for h in homes:
        if re.search(
            r"\b"
            + re.escape(h["name"].lower().removeprefix("the ").split()[0])
            + r"\b",
            text,
        ):
            return h["id"]
    for i, word in enumerate(["first", "second", "third"]):
        if word in text or f"#{i + 1}" in text:
            return req.matches[i] if i < len(req.matches) else None
    if "cheapest" in text and req.matches:
        options = [h for h in homes if h["id"] in req.matches]
        if options:
            return min(options, key=lambda h: h["rent"])["id"]
    if re.search(r"\b(compare|each|policies|all three|all of them)\b", text):
        return None
    return req.selected or (req.matches[0] if len(req.matches) == 1 else None)
