"""Produce self-contained imports. Each webhook computes a plan. Only the worker commits it."""

import json
import uuid
from pathlib import Path

FLOWS = {
    "intake": (
        "Summarize inquiry",
        """
const f = d.preferences;
const needs = [f.beds === 0 ? 'studio' : f.beds ? f.beds + ' bedrooms' : '', f.area,
 f.rent != null ? 'up to ₱' + f.rent.toLocaleString('en-US') : '',
 f.pets ? 'pets' : '', f.parking ? 'parking' : ''].filter(Boolean);
const summary = d.tenant + ' · ' + d.request + ' · ' + d.name +
 (needs.length ? ' — ' + needs.join(', ') : '');
return {summary};""",
    ),
    "crm": (
        "Match contact and deal",
        """
if(!d.email.endsWith('@example.com')) throw Error('Synthetic contacts only');
return {contact:d.email.toLowerCase(), deal:d.reference, stage:d.stage, agent:d.agent};""",
    ),
    "assign": (
        "Route by open workload",
        """
const team = Object.entries(d.loads).sort((a,b)=>a[1]-b[1]);
const agent = team[0][0];
return {agent, notice: agent + ' · New inquiry from ' + d.tenant + ' for ' + d.name};""",
    ),
    "draft": (
        "Prepare reply for review",
        """
const greeting = 'Hi ' + d.tenant.split(' ')[0] + ',';
const fact = d.name + ' in ' + d.area + ' rents for ₱' + d.rent.toLocaleString('en-US') + ' per month.';
const lines = {Viewing:'What day would you prefer for a viewing?', Details:'What else would you like to know about the home?', 'Lease terms':'The minimum lease is ' + d.lease + ' months. Would this work for you?'};
return {draft:[greeting, fact + ' ' + d.notes, lines[d.request], d.agent].join('\\n\\n')};""",
    ),
    "calendar": (
        "Format viewing invitation",
        """
if(!d.slot) throw Error('Missing reservation');
return {title:'Viewing · '+d.name+' with '+d.tenant, slot:d.slot};""",
    ),
    "reminder": (
        "Check for a reply",
        """
const active=d.stage==='Contacted' && !d.replied && d.due && Date.parse(d.due)<=Date.now();
return {reminder:active ? 'No reply from '+d.tenant+' about '+d.name+'. Review the conversation before following up.' : null};""",
    ),
    "report": (
        "Compile daily activity",
        """
const total=d.stages.reduce((n,row)=>n+row.count,0);
const breakdown=d.stages.map(x=>x.stage+' '+x.count).join(' · ');
return {report:total+' inquiries · '+d.today+' new today · '+d.upcoming+' upcoming viewings · '+d.overdue+' overdue'+(breakdown?' — '+breakdown:'')};""",
    ),
    "recovery": (
        "Escalate failed execution",
        """
return {notice:'Run #'+d.id+' · '+d.kind+' needs attention after '+d.attempts+' attempts. Check the connection and replay.'};""",
    ),
    "onboarding": (
        "Start tenant onboarding",
        """
if (d.stage!=='Won' || !d.agent || !d.won_on) throw Error('Expected a Won lead');
return {handoff:{reference:d.reference,tenant:d.tenant,email:d.email,home:d.name,agent:d.agent,start:d.won_on,stage:d.stage}};""",
    ),
}


def export():
    for i, (key, (label, body)) in enumerate(FLOWS.items(), 1):
        name = f"LF{i:02d}{key}"

        def uid(s, name=name):
            return str(uuid.uuid5(uuid.NAMESPACE_URL, name + s))

        source = "Receive " + key
        js = (
            """const {event, data:d} = $input.first().json.body;
if (!event || !d) throw Error('Missing event');
const plan=()=>{"""
            + body
            + """
};
return [{json:{event, execution:String($execution.id), ...plan()}}];"""
        )
        wf = {
            "id": name,
            "name": "LeadFlow " + str(i) + " · " + label,
            "active": False,
            "settings": {"executionOrder": "v1"},
            "nodes": [
                {
                    "id": uid("in"),
                    "name": source,
                    "type": "n8n-nodes-base.webhook",
                    "typeVersion": 2,
                    "position": [0, 0],
                    "webhookId": uid("hook"),
                    "parameters": {
                        "httpMethod": "POST",
                        "path": "leadflow-" + key,
                        "responseMode": "lastNode",
                        "responseData": "firstEntryJson",
                        "options": {},
                    },
                },
                {
                    "id": uid("code"),
                    "name": label,
                    "type": "n8n-nodes-base.code",
                    "typeVersion": 2,
                    "position": [300, 0],
                    "parameters": {"jsCode": js},
                },
            ],
            "connections": {
                source: {"main": [[{"node": label, "type": "main", "index": 0}]]}
            },
        }
        (Path(__file__).parent / "workflows" / (name + ".json")).write_text(
            json.dumps(wf, indent=2, ensure_ascii=False) + "\n", encoding="utf8"
        )


if __name__ == "__main__":
    export()
